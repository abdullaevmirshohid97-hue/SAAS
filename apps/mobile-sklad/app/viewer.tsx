import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Dimensions, FlatList, StatusBar, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { T, Touch } from '../src/ui/kit';
import { FullImage, viewerData } from '../src/ui/media';

/** To'liq ekran surat: chapga/o'ngga surish, asosiy nusxa telefon xotirasida saqlanadi. */
export default function Viewer() {
  const insets = useSafeAreaInsets();
  const { items, index, title } = viewerData();
  const [page, setPage] = useState(index);
  const W = Dimensions.get('window').width;
  const cur = items[page];
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar barStyle="light-content" />
      <FlatList
        data={items}
        horizontal
        pagingEnabled
        initialScrollIndex={index}
        getItemLayout={(_, i) => ({ length: W, offset: W * i, index: i })}
        showsHorizontalScrollIndicator={false}
        keyExtractor={(x, i) => `${x.ref?.sha ?? x.local ?? 'x'}-${i}`}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
        renderItem={({ item }) => (
          <View style={{ width: W, flex: 1 }}>
            <FullImage item={item} />
          </View>
        )}
      />
      <View
        style={{
          position: 'absolute',
          top: insets.top + 8,
          left: 12,
          right: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <Touch
          onPress={() => router.back()}
          accessibilityLabel="Yopish"
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: 'rgba(255,255,255,0.14)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="close" size={24} color="#fff" />
        </Touch>
        <View style={{ flex: 1 }}>
          {!!title && (
            <T v="bodyStrong" color="#fff" numberOfLines={1}>
              {title}
            </T>
          )}
          <T v="caption" color="rgba(255,255,255,0.7)">
            {items.length > 1 ? `${page + 1} / ${items.length}` : ''}
            {cur?.note ? `  ${cur.note}` : ''}
          </T>
        </View>
      </View>
    </View>
  );
}
