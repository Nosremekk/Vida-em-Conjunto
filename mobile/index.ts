import { registerRootComponent } from 'expo';

import App from './src/App';
import { registerWidgets } from './src/widgets/registerWidgets';

registerWidgets();
registerRootComponent(App);
