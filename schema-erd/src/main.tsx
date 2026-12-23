import 'datocms-react-ui/styles.css';
import { connect } from 'datocms-plugin-sdk';
import { mount } from './utils/mount';

connect({
  settingsAreaSidebarItemGroups() {
    return [
      {
        label: 'ERD generator',
        items: [
          {
            label: 'Schema ERD',
            icon: 'network',
            pointsTo: { pageId: 'svg' },
          },
        ],
        placement: ['after', 'properties'],
      },
    ];
  },
  renderPage(_pageId, ctx) {
    mount(import('./entrypoints/Graphviz'), ctx);
  },
});
