//! Speech recognition runs fastest on the big cores alone: every step waits for its slowest thread.

/// More threads than this did not help on any phone tinyasr was measured on.
const MOST: usize = 4;

/// How many threads recognition should use.
pub fn fast_count() -> usize {
    system::fast_count().clamp(1, MOST)
}

/// Moves the calling thread, and the threads it starts, to the big cores.
pub fn claim_fast() {
    system::claim_fast();
}

#[cfg(target_os = "android")]
mod system {
    /// `cpu_set_t` of 64-bit bionic: one bit per core.
    type CpuSet = [u64; 16];

    unsafe extern "C" {
        fn sched_setaffinity(thread: i32, size: usize, cores: *const CpuSet) -> i32;
    }

    /// The cores within a tenth of the fastest one. Empty when the kernel does not say.
    fn fast() -> Vec<usize> {
        let capacity: Vec<u32> = (0..CpuSet::default().len() * 64)
            .map_while(|cpu| std::fs::read_to_string(format!("/sys/devices/system/cpu/cpu{cpu}/cpu_capacity")).ok())
            .map(|text| text.trim().parse().unwrap_or(0))
            .collect();
        let most = capacity.iter().copied().max().unwrap_or(0);
        (0..capacity.len()).filter(|&cpu| most > 0 && capacity[cpu] * 10 >= most * 9).collect()
    }

    pub fn fast_count() -> usize {
        fast().len()
    }

    pub fn claim_fast() {
        let fast = fast();
        if fast.is_empty() {
            return;
        }
        let mut cores = CpuSet::default();
        for cpu in fast {
            cores[cpu / 64] |= 1 << (cpu % 64);
        }
        // SAFETY: the pointer and the size describe `cores`, and 0 is the calling thread. If the system refuses, the
        // thread stays where it was, which is only slower.
        unsafe { sched_setaffinity(0, size_of::<CpuSet>(), &cores) };
    }
}

#[cfg(target_vendor = "apple")]
mod system {
    use std::ffi::{c_char, c_int, c_uint, c_void};

    const QOS_CLASS_USER_INITIATED: c_uint = 0x19;

    unsafe extern "C" {
        fn sysctlbyname(
            name: *const c_char,
            old: *mut c_void,
            old_size: *mut usize,
            new: *mut c_void,
            new_size: usize,
        ) -> c_int;
        fn pthread_set_qos_class_self_np(class: c_uint, relative_priority: c_int) -> c_int;
    }

    pub fn fast_count() -> usize {
        let mut count: c_int = 0;
        let mut size = size_of::<c_int>();
        // SAFETY: the name is NUL-terminated and the two out-pointers describe `count`.
        let result = unsafe {
            sysctlbyname(
                c"hw.perflevel0.physicalcpu".as_ptr(),
                (&raw mut count).cast(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        if result == 0 { count.max(0) as usize } else { 0 }
    }

    /// Apple has no affinity; the scheduler puts user-initiated work on the performance cores.
    pub fn claim_fast() {
        // SAFETY: changes only the calling thread.
        unsafe { pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED, 0) };
    }
}

#[cfg(not(any(target_os = "android", target_vendor = "apple")))]
mod system {
    pub fn fast_count() -> usize {
        1
    }

    pub fn claim_fast() {}
}
