import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { CoupleNoteWidget } from './CoupleNoteWidget';
import { MilestonesWidget } from './MilestonesWidget';
import {
  fetchMilestoneWidgetDataWithFallback,
  fetchWidgetDataWithFallback,
} from './widgetData';

export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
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
}
