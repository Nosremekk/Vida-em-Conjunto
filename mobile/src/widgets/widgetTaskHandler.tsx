import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { CoupleNoteWidget } from './CoupleNoteWidget';
import { MilestonesWidget } from './MilestonesWidget';
import {
  fetchMilestoneWidgetDataWithFallback,
  fetchWidgetDataWithFallback,
} from './widgetData';

export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  try {
    switch (props.widgetAction) {
      case 'WIDGET_ADDED':
      case 'WIDGET_UPDATE':
      case 'WIDGET_RESIZED':
      case 'WIDGET_CLICK': {
        if (props.widgetInfo.widgetName === 'MilestonesWidget') {
          const msData = await fetchMilestoneWidgetDataWithFallback();
          props.renderWidget(<MilestonesWidget data={msData} />);
        } else {
          const data = await fetchWidgetDataWithFallback();
          props.renderWidget(<CoupleNoteWidget data={data} />);
        }
        break;
      }
      case 'WIDGET_DELETED':
      default:
        break;
    }
  } catch {
    if (props.widgetInfo.widgetName === 'MilestonesWidget') {
      props.renderWidget(
        <MilestonesWidget
          data={{
            kicker: 'CONTAGEM',
            countLabel: '—',
            title: 'Abra o app para atualizar.',
            dateLabel: 'DIÁRIO',
            isOfflineCache: true,
          }}
        />,
      );
    } else {
      props.renderWidget(
        <CoupleNoteWidget
          data={{
            hasContent: false,
            authorName: 'DIÁRIO',
            authorInitial: 'D',
            authorAccent: '#B85D43',
            body: 'Abra o app para atualizar o recado.',
            updatedLabel: 'OFFLINE',
            isOfflineCache: true,
          }}
        />,
      );
    }
  }
}
