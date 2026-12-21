import React, { useEffect, useState } from 'react';
import { Image, ImageResizeMode, ImageStyle, Platform, StyleProp, View } from 'react-native';

import { api } from '../api/client';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';

export function AuthImage({
  path,
  style,
  resizeMode = 'cover',
}: {
  path: string;
  style?: StyleProp<ImageStyle>;
  resizeMode?: ImageResizeMode;
}) {
  const { colors } = useTheme();
  const [webBlobUrl, setWebBlobUrl] = useState<string | null>(null);
  const fullUrl = api.buildUrl(path);
  const token = api.getAccessToken();

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    let objectUrl: string | null = null;

    fetch(fullUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setWebBlobUrl(objectUrl);
      })
      .catch(() => {
        // Ignora erro de imagem offline
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fullUrl, token]);

  if (Platform.OS === 'web') {
    if (!webBlobUrl) {
      return (
        <View
          style={[
            { backgroundColor: colors.surfaceMuted, borderRadius: RADII.image },
            style,
          ]}
        />
      );
    }
    return <Image source={{ uri: webBlobUrl }} style={style} resizeMode={resizeMode} />;
  }

  return (
    <Image
      source={{
        uri: fullUrl,
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      }}
      style={style}
      resizeMode={resizeMode}
    />
  );
}
