import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { MilestoneWidgetViewModel } from './widgetData';

export function MilestonesWidget({ data }: { data: MilestoneWidgetViewModel }) {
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
        <TextWidget
          text={data.kicker}
          style={{
            fontSize: 10,
            color: '#6B665E',
            fontFamily: 'monospace',
          }}
        />
        <TextWidget
          text={data.isOfflineCache ? 'CACHE' : 'MARCOS'}
          style={{
            fontSize: 9,
            color: '#918B82',
            fontFamily: 'monospace',
          }}
        />
      </FlexWidget>

      <FlexWidget
        style={{
          width: 'match_parent',
          flex: 1,
          justifyContent: 'center',
        }}
      >
        <TextWidget
          text={data.countLabel}
          style={{
            fontSize: 26,
            color: '#B85D43',
            fontFamily: 'monospace',
            fontWeight: 'bold',
          }}
        />
        <TextWidget
          text={data.title}
          maxLines={2}
          truncate="END"
          style={{
            fontSize: 14,
            color: '#1F1E1C',
            fontFamily: 'serif',
            marginTop: 4,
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
          text={data.dateLabel}
          style={{
            fontSize: 10,
            color: '#6B665E',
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
