import React from 'react';
import { registerWidgetTaskHandler, requestWidgetUpdate } from 'react-native-android-widget';

import { CoupleNoteWidget } from './CoupleNoteWidget';
import { MilestonesWidget } from './MilestonesWidget';
import {
  fetchMilestoneWidgetDataWithFallback,
  fetchWidgetDataWithFallback,
} from './widgetData';
import { widgetTaskHandler } from './widgetTaskHandler';

export function registerWidgets(): void {
  registerWidgetTaskHandler(widgetTaskHandler);
}

export async function refreshAndroidWidgets(): Promise<void> {
  try {
    const [noteData, msData] = await Promise.all([
      fetchWidgetDataWithFallback(),
      fetchMilestoneWidgetDataWithFallback(),
    ]);
    await Promise.all([
      requestWidgetUpdate({
        widgetName: 'CoupleNoteWidget',
        renderWidget: () => React.createElement(CoupleNoteWidget, { data: noteData }),
      }).catch(() => {}),
      requestWidgetUpdate({
        widgetName: 'MilestonesWidget',
        renderWidget: () => React.createElement(MilestonesWidget, { data: msData }),
      }).catch(() => {}),
    ]);
  } catch {
    // Ignora caso não haja widget na tela inicial
  }
}
