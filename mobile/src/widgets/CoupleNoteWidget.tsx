import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { WidgetViewModel } from './widgetData';

export function CoupleNoteWidget({ data }: { data: WidgetViewModel }) {
  const accentHex = (
    data.authorAccent.startsWith('#') ? data.authorAccent : '#B85D43'
  ) as `#${string}`;

  return (
    <FlexWidget
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: '#F7F4EE',
        borderColor: '#E2DBD0',
        borderWidth: 1,
        borderRadius: 6,
        padding: 14,
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
      clickAction="OPEN_APP"
    >
      <FlexWidget
        style={{
          width: 'match_parent',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <FlexWidget
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              borderWidth: 1,
              borderColor: accentHex,
              backgroundColor: '#EFEAE0',
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 8,
            }}
          >
            <TextWidget
              text={data.authorInitial}
              style={{
                fontSize: 10,
                color: accentHex,
                fontFamily: 'monospace',
              }}
            />
          </FlexWidget>
          <TextWidget
            text={data.authorName}
            style={{
              fontSize: 11,
              color: '#6B665E',
              fontFamily: 'sans-serif-medium',
            }}
          />
        </FlexWidget>

        <FlexWidget
          clickAction="REFRESH_WIDGET"
          style={{
            borderWidth: 1,
            borderColor: '#E2DBD0',
            backgroundColor: '#FFFDFA',
            borderRadius: 2,
            paddingHorizontal: 6,
            paddingVertical: 2,
          }}
        >
          <TextWidget
            text={data.isOfflineCache ? 'CACHE' : data.updatedLabel}
            style={{
              fontSize: 10,
              color: '#6B665E',
              fontFamily: 'monospace',
            }}
          />
        </FlexWidget>
      </FlexWidget>

      <FlexWidget
        style={{
          width: 'match_parent',
          flex: 1,
          justifyContent: 'center',
          paddingVertical: 6,
        }}
      >
        <TextWidget
          text={data.body}
          maxLines={4}
          truncate="END"
          style={{
            fontSize: 15,
            color: '#1F1E1C',
            fontFamily: 'serif',
          }}
        />
      </FlexWidget>

      <FlexWidget
        style={{
          width: 'match_parent',
          borderTopWidth: 1,
          borderTopColor: '#E2DBD0',
          paddingTop: 6,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <TextWidget
          text="DIÁRIO"
          style={{
            fontSize: 10,
            color: '#918B82',
            fontFamily: 'monospace',
          }}
        />
        <TextWidget
          text="ATUALIZAR"
          clickAction="REFRESH_WIDGET"
          style={{
            fontSize: 10,
            color: '#B85D43',
            fontFamily: 'monospace',
          }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}
