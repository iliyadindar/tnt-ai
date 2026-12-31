//! Int8 GEMM for the shifted int8 affine (`int8shiftAlphaAll`), in pure Rust.
//!
//! This file replaces upstream's gemmology/xsimd C++ shim. Upstream compiles its ARM
//! kernel for `armv8.4-a+i8mm` with no runtime check, so it dies with SIGILL on every
//! phone older than ARMv8.6 and in the iOS simulator on an M1, and it calls
//! `std::aligned_alloc`, which Android only has from API 28.
//!
//! The kernel is chosen once per weight, at run time:
//!
//! | arch    | kernel     | needs                                  |
//! |---------|------------|----------------------------------------|
//! | aarch64 | `dotprod`  | ARMv8.2 dot product (`sdot`)           |
//! | aarch64 | `neon`     | nothing beyond the aarch64 baseline    |
//! | x86_64  | `avx2`     | AVX2                                   |
//! | x86_64  | `sse2`     | nothing beyond the x86_64 baseline     |
//! | other   | `scalar`   |                                        |
//!
//! Every kernel accumulates exact i32 sums, so all of them return the same bits as
//! [`crate::ops::intgemm_affine`]. The tests below hold them to that.
//!
//! The weight keeps the layout of the model file (`[n, k]`, one row per output column),
//! so a [`PreparedB`] over a memory-mapped model is a view and costs no heap.

use crate::model::Bytes;

/// Columns computed per kernel call.
const COLS: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kernel {
    #[cfg(target_arch = "aarch64")]
    DotProd,
    #[cfg(target_arch = "aarch64")]
    Neon,
    #[cfg(target_arch = "x86_64")]
    Avx2,
    #[cfg(target_arch = "x86_64")]
    Sse2,
    Scalar,
}

impl Kernel {
    /// Kernels this CPU can run, fastest first.
    pub fn available() -> Vec<Kernel> {
        let mut v = Vec::new();
        #[cfg(target_arch = "aarch64")]
        {
            if std::arch::is_aarch64_feature_detected!("dotprod") {
                v.push(Kernel::DotProd);
            }
            v.push(Kernel::Neon);
        }
        #[cfg(target_arch = "x86_64")]
        {
            if std::arch::is_x86_feature_detected!("avx2") {
                v.push(Kernel::Avx2);
            }
            v.push(Kernel::Sse2);
        }
        v.push(Kernel::Scalar);
        v
    }

    pub fn name(self) -> &'static str {
        match self {
            #[cfg(target_arch = "aarch64")]
            Kernel::DotProd => "dotprod",
            #[cfg(target_arch = "aarch64")]
            Kernel::Neon => "neon",
            #[cfg(target_arch = "x86_64")]
            Kernel::Avx2 => "avx2",
            #[cfg(target_arch = "x86_64")]
            Kernel::Sse2 => "sse2",
            Kernel::Scalar => "scalar",
        }
    }
}

/// The kernel new weights use on this CPU.
pub fn backend() -> &'static str {
    Kernel::available()[0].name()
}

/// An int8 weight `[n, k]` (row-major, logically transposed) plus the kernel to run it.
pub struct PreparedB {
    data: Bytes,
    n: usize,
    k: usize,
    kernel: Kernel,
}

impl PreparedB {
    /// `data` holds at least `n * k` int8 values; anything after them is ignored.
    ///
    /// # Panics
    /// If `data` is shorter than `n * k`.
    pub fn new(data: Bytes, n: usize, k: usize) -> PreparedB {
        PreparedB::with_kernel(data, n, k, Kernel::available()[0])
    }

    /// # Panics
    /// If `data` is shorter than `n * k`, or this CPU cannot run `kernel`.
    pub fn with_kernel(data: Bytes, n: usize, k: usize, kernel: Kernel) -> PreparedB {
        assert!(data.len() >= n * k, "B needs n * k bytes");
        assert!(
            Kernel::available().contains(&kernel),
            "{} is not available on this CPU",
            kernel.name()
        );
        PreparedB { data, n, k, kernel }
    }

    /// `out[m, n] = unquant * (A[m,k] . W[k,n]) + bias[n]`, resizing `out` to `[m, n]`.
    /// `a` is the shifted activation, so its values are at most 254.
    ///
    /// # Panics
    /// If `a.len() != m * k` or `bias.len() != n`.
    pub fn matmul_into(&self, a: &[u8], m: usize, unquant: f32, bias: &[f32], out: &mut Vec<f32>) {
        let (n, k) = (self.n, self.k);
        assert_eq!(a.len(), m * k, "A length must be m * k");
        assert_eq!(bias.len(), n, "bias length must be n");
        debug_assert!(a.iter().all(|&v| v <= 254), "A must be shifted by 127");
        out.clear();
        out.resize(m * n, 0.0);
        let b: &[u8] = &self.data[..n * k];
        let whole = n / COLS * COLS;

        for col in (0..whole).step_by(COLS) {
            let block = &b[col * k..(col + COLS) * k];
            for row in 0..m {
                let sums = self.dot4(&a[row * k..(row + 1) * k], block);
                for (c, sum) in sums.into_iter().enumerate() {
                    out[row * n + col + c] = unquant * sum as f32 + bias[col + c];
                }
            }
        }
        for col in whole..n {
            let column = &b[col * k..(col + 1) * k];
            for row in 0..m {
                let sum = dot_scalar(&a[row * k..(row + 1) * k], column);
                out[row * n + col] = unquant * sum as f32 + bias[col];
            }
        }
    }

    /// Copy row `id` of the weight into `out`.
    ///
    /// # Panics
    /// If `out.len() != k` or `id >= n`.
    pub fn read_row(&self, id: usize, out: &mut [i8]) {
        assert_eq!(out.len(), self.k, "out length must be k");
        assert!(id < self.n, "row id {id} out of range (n = {})", self.n);
        let row = &self.data[id * self.k..(id + 1) * self.k];
        for (o, &v) in out.iter_mut().zip(row) {
            *o = v as i8;
        }
    }

    #[inline(always)]
    fn dot4(&self, a: &[u8], b: &[u8]) -> [i32; COLS] {
        assert_eq!(b.len(), a.len() * COLS);
        let k = a.len();
        let body = k / 16 * 16;
        // SAFETY: `with_kernel` checked the CPU feature. The kernels read `body` bytes from
        // `a` and from each of the four `k`-byte rows of `b`, all in bounds by the assert.
        let mut sums = unsafe {
            match self.kernel {
                #[cfg(target_arch = "aarch64")]
                Kernel::DotProd => arm::dot4_dotprod(a.as_ptr(), b.as_ptr(), k, body),
                #[cfg(target_arch = "aarch64")]
                Kernel::Neon => arm::dot4_neon(a.as_ptr(), b.as_ptr(), k, body),
                #[cfg(target_arch = "x86_64")]
                Kernel::Avx2 => x86::dot4_avx2(a.as_ptr(), b.as_ptr(), k, body),
                #[cfg(target_arch = "x86_64")]
                Kernel::Sse2 => x86::dot4_sse2(a.as_ptr(), b.as_ptr(), k, body),
                Kernel::Scalar => std::array::from_fn(|c| dot_scalar(&a[..body], &b[c * k..c * k + body])),
            }
        };
        if body < k {
            for (c, sum) in sums.iter_mut().enumerate() {
                *sum += dot_scalar(&a[body..], &b[c * k + body..(c + 1) * k]);
            }
        }
        sums
    }
}

fn dot_scalar(a: &[u8], b: &[u8]) -> i32 {
    a.iter().zip(b).map(|(&x, &y)| x as i32 * (y as i8) as i32).sum()
}

/// Both kernels want a signed activation, so they compute `(a - 127) . b` and add
/// `127 * sum(b)` back. Subtracting 127 rather than 128 keeps the widening NEON path in
/// range: two products of at most `127 * 128` fit an i16.
#[cfg(target_arch = "aarch64")]
mod arm {
    use super::COLS;
    use core::arch::aarch64::*;
    use core::arch::asm;

    /// `acc += a . b` per group of four bytes. `vdotq_s32` is not stable Rust yet.
    #[inline]
    #[target_feature(enable = "neon,dotprod")]
    unsafe fn sdot(mut acc: int32x4_t, a: int8x16_t, b: int8x16_t) -> int32x4_t {
        asm!(
            "sdot {acc:v}.4s, {a:v}.16b, {b:v}.16b",
            acc = inout(vreg) acc,
            a = in(vreg) a,
            b = in(vreg) b,
            options(pure, nomem, nostack, preserves_flags),
        );
        acc
    }

    #[target_feature(enable = "neon,dotprod")]
    pub unsafe fn dot4_dotprod(a: *const u8, b: *const u8, stride: usize, len: usize) -> [i32; COLS] {
        let shift = vdupq_n_u8(127);
        let ones = vdupq_n_s8(1);
        let mut acc = [vdupq_n_s32(0); COLS];
        let mut sum_b = [vdupq_n_s32(0); COLS];
        let mut off = 0;
        while off < len {
            let av = vreinterpretq_s8_u8(vsubq_u8(vld1q_u8(a.add(off)), shift));
            for c in 0..COLS {
                let bv = vld1q_s8(b.add(c * stride + off) as *const i8);
                acc[c] = sdot(acc[c], av, bv);
                sum_b[c] = sdot(sum_b[c], ones, bv);
            }
            off += 16;
        }
        core::array::from_fn(|c| vaddvq_s32(acc[c]) + 127 * vaddvq_s32(sum_b[c]))
    }

    #[target_feature(enable = "neon")]
    pub unsafe fn dot4_neon(a: *const u8, b: *const u8, stride: usize, len: usize) -> [i32; COLS] {
        let shift = vdupq_n_u8(127);
        let mut acc = [vdupq_n_s32(0); COLS];
        let mut sum_b = [vdupq_n_s32(0); COLS];
        let mut off = 0;
        while off < len {
            let av = vreinterpretq_s8_u8(vsubq_u8(vld1q_u8(a.add(off)), shift));
            for c in 0..COLS {
                let bv = vld1q_s8(b.add(c * stride + off) as *const i8);
                let lo = vmull_s8(vget_low_s8(av), vget_low_s8(bv));
                acc[c] = vpadalq_s16(acc[c], vmlal_high_s8(lo, av, bv));
                sum_b[c] = vpadalq_s16(sum_b[c], vpaddlq_s8(bv));
            }
            off += 16;
        }
        core::array::from_fn(|c| vaddvq_s32(acc[c]) + 127 * vaddvq_s32(sum_b[c]))
    }
}

/// Both kernels widen to i16 before multiplying. `maddubs` would be faster, but it
/// saturates its i16 sums, which changes results.
#[cfg(target_arch = "x86_64")]
mod x86 {
    use super::COLS;
    use core::arch::x86_64::*;

    #[target_feature(enable = "avx2")]
    pub unsafe fn dot4_avx2(a: *const u8, b: *const u8, stride: usize, len: usize) -> [i32; COLS] {
        let mut acc = [_mm256_setzero_si256(); COLS];
        let mut off = 0;
        while off < len {
            let av = _mm256_cvtepu8_epi16(_mm_loadu_si128(a.add(off) as *const __m128i));
            for c in 0..COLS {
                let bv = _mm256_cvtepi8_epi16(_mm_loadu_si128(b.add(c * stride + off) as *const __m128i));
                acc[c] = _mm256_add_epi32(acc[c], _mm256_madd_epi16(av, bv));
            }
            off += 16;
        }
        core::array::from_fn(|c| {
            sum4(_mm_add_epi32(_mm256_castsi256_si128(acc[c]), _mm256_extracti128_si256::<1>(acc[c])))
        })
    }

    #[target_feature(enable = "sse2")]
    pub unsafe fn dot4_sse2(a: *const u8, b: *const u8, stride: usize, len: usize) -> [i32; COLS] {
        let zero = _mm_setzero_si128();
        let mut acc = [zero; COLS];
        let mut off = 0;
        while off < len {
            let av = _mm_loadu_si128(a.add(off) as *const __m128i);
            let (a_lo, a_hi) = (_mm_unpacklo_epi8(av, zero), _mm_unpackhi_epi8(av, zero));
            for c in 0..COLS {
                let bv = _mm_loadu_si128(b.add(c * stride + off) as *const __m128i);
                let sign = _mm_cmpgt_epi8(zero, bv);
                let lo = _mm_madd_epi16(a_lo, _mm_unpacklo_epi8(bv, sign));
                let hi = _mm_madd_epi16(a_hi, _mm_unpackhi_epi8(bv, sign));
                acc[c] = _mm_add_epi32(acc[c], _mm_add_epi32(lo, hi));
            }
            off += 16;
        }
        core::array::from_fn(|c| sum4(acc[c]))
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    unsafe fn sum4(v: __m128i) -> i32 {
        let v = _mm_add_epi32(v, _mm_shuffle_epi32::<0b01_00_11_10>(v));
        let v = _mm_add_epi32(v, _mm_shuffle_epi32::<0b10_11_00_01>(v));
        _mm_cvtsi128_si32(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ops;

    /// Deterministic bytes; the tests need spread, not quality.
    fn bytes(seed: u32, len: usize) -> Vec<u8> {
        let mut s = seed;
        (0..len)
            .map(|_| {
                s = s.wrapping_mul(1664525).wrapping_add(1013904223);
                (s >> 24) as u8
            })
            .collect()
    }

    fn check(a: &[u8], b: &[u8], m: usize, n: usize, k: usize) {
        let bias: Vec<f32> = (0..n).map(|i| i as f32 * 0.25 - 3.0).collect();
        let b_i8: Vec<i8> = b.iter().map(|&v| v as i8).collect();
        let want = ops::intgemm_affine(a, m, k, &b_i8, n, 0.0007, &bias);
        for kernel in Kernel::available() {
            let pb = PreparedB::with_kernel(Bytes::Owned(b.to_vec()), n, k, kernel);
            let mut got = Vec::new();
            pb.matmul_into(a, m, 0.0007, &bias, &mut got);
            assert_eq!(got, want, "{} m={m} n={n} k={k}", kernel.name());
        }
    }

    #[test]
    fn every_kernel_matches_the_scalar_reference() {
        for (m, n, k) in [(1, 1, 16), (1, 4, 256), (3, 7, 48), (5, 33, 384), (2, 6, 37), (4, 5, 7)] {
            let a: Vec<u8> = bytes(7, m * k).into_iter().map(|v| v.min(254)).collect();
            check(&a, &bytes(11, n * k), m, n, k);
        }
    }

    /// The largest products of either sign, where a 16-bit accumulator would overflow.
    #[test]
    fn extreme_values_do_not_overflow() {
        for a in [0u8, 254] {
            for b in [127i8, -127, -128] {
                check(&[a; 1536], &vec![b as u8; 1536 * 4], 1, 4, 1536);
            }
        }
    }

    #[test]
    fn read_row_returns_the_stored_row() {
        let b = bytes(3, 5 * 32);
        let pb = PreparedB::new(Bytes::Owned(b.clone()), 5, 32);
        let mut row = vec![0i8; 32];
        pb.read_row(3, &mut row);
        assert!(row.iter().zip(&b[96..128]).all(|(&r, &v)| r == v as i8));
    }
}
