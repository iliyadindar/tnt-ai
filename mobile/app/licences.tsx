import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/src/components/Page';
import { Words } from '@/src/components/Words';
import licences from '@/src/licences.json';

const paragraphs = Object.entries(licences.texts).flatMap(([name, text]) => [
  { heading: true, text: name },
  ...text.split('\n\n').map((paragraph) => ({ heading: false, text: paragraph })),
]);

export default function Licences() {
  const insets = useSafeAreaInsets();
  return (
    <Page title="Licences">
      <FlatList
        data={paragraphs}
        keyExtractor={(_, index) => String(index)}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        ListHeaderComponent={
          <View style={styles.parts}>
            <Words size={16}>TNT AI is free software under the GNU Affero General Public License, version 3.</Words>
            {licences.parts.map(({ name, by, licence }) => (
              <View key={name}>
                <Words size={16} font="medium">
                  {name}
                </Words>
                <Words size={14} color="soft">{`${licence}. ${by}`}</Words>
              </View>
            ))}
          </View>
        }
        renderItem={({ item }) =>
          item.heading ? (
            <Words accessibilityRole="header" size={16} font="strong" style={styles.heading}>
              {item.text}
            </Words>
          ) : (
            <Words size={14} color="soft">
              {item.text}
            </Words>
          )
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 8, gap: 12 },
  parts: { gap: 16 },
  heading: { marginTop: 24 },
});
