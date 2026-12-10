import React, {
  useState, useEffect, useContext, useRef, useCallback
} from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';

import ElementsList from 'src/apps/mydb/elements/list/ElementsList';
import ElementDetails from 'src/apps/mydb/elements/details/ElementDetails';
import ElementStore from 'src/stores/alt/stores/ElementStore';
import UIStore from 'src/stores/alt/stores/UIStore';
import ErrorBoundary from 'src/components/common/ErrorBoundary';
import PanelCollapseButton from 'src/apps/mydb/mainNavigation/PanelCollapseButton';
import { StoreContext } from 'src/stores/mobx/RootStore';
import { observer } from 'mobx-react';

const defaultLayout = [40, 60];
const isLayoutCollapsed = (layout) => layout[0] === 0;

function Elements() {
  const { deviceDescriptions } = useContext(StoreContext);
  const { sequenceBasedMacromoleculeSamples } = useContext(StoreContext);
  const [showDetailView, setShowDetailView] = useState(false);
  const [isCollapsed, setCollapsed] = useState(true);
  const [returnLayout, setReturnLayout] = useState(null);
  const [currentElementKey, setCurrentElementKey] = useState(null);
  const [currentCollectionId, setCurrentCollectionId] = useState(null);
  const panelRef = useRef(null);

  useEffect(() => {
    const onElementStoreChange = ({ currentElement }) => {
      if (currentElement && currentElement.type === 'device_description') {
        deviceDescriptions.addDeviceDescriptionToOpen(currentElement);
      }
      if (currentElement && currentElement.type === 'sequence_based_macromolecule_sample') {
        sequenceBasedMacromoleculeSamples.addSequenceBasedMacromoleculeSampleToOpen(currentElement);
      }
      setShowDetailView(currentElement !== null);
      setCurrentElementKey(currentElement ? `${currentElement.type}-${currentElement.id}` : null);
    };

    ElementStore.listen(onElementStoreChange);
    onElementStoreChange(ElementStore.getState());
    return () => ElementStore.unlisten(onElementStoreChange);
  }, []);

  useEffect(() => {
    const onUIStoreChange = ({ currentCollection }) => {
      setCurrentCollectionId(currentCollection ? currentCollection.id : null);
    };

    UIStore.listen(onUIStoreChange);
    onUIStoreChange(UIStore.getState());
    return () => UIStore.unlisten(onUIStoreChange);
  }, []);

  const toggleListView = useCallback(() => {
    if (!panelRef.current) return;
    const panel = panelRef.current;

    const layout = panel.getLayout();
    if (isLayoutCollapsed(layout)) {
      if (returnLayout) {
        panel.setLayout(returnLayout);
        setReturnLayout(null);
      } else {
        panel.setLayout(defaultLayout);
      }
    } else {
      setReturnLayout(layout);
      panel.setLayout([0, 100]);
    }
  }, [returnLayout]);

  const onLayout = useCallback((layout) => {
    setCollapsed(isLayoutCollapsed(layout));
  }, []);

  return (
    <PanelGroup
      autoSaveId="elements-panel"
      direction="horizontal"
      ref={panelRef}
      onLayout={onLayout}
    >
      <Panel
        id="elements-list-view"
        order={1}
        collapsible
        defaultSize={showDetailView ? defaultLayout[0] : 100}
        className="w-0"
      >
        <div className="h-100 pt-4 px-4 overflow-x-auto min-w-0">
          <ErrorBoundary resetKeys={[currentCollectionId]}>
            <ElementsList overview={!showDetailView} />
          </ErrorBoundary>
        </div>
      </Panel>

      {showDetailView && (
        <>
          <PanelResizeHandle className="panel-resize-handle">
            <PanelCollapseButton indented={isCollapsed} isCollapsed={isCollapsed} onClick={toggleListView} />
          </PanelResizeHandle>
          <Panel
            id="elements-detail-view"
            order={2}
            defaultSize={defaultLayout[1]}
            className="w-0"
          >
            <div className="h-100 pt-4 px-4 overflow-x-auto">
              <div className="h-100">
                <ErrorBoundary resetKeys={[currentElementKey]}>
                  <ElementDetails />
                </ErrorBoundary>
              </div>
            </div>
          </Panel>
        </>
      )}
    </PanelGroup>
  );
}

export default observer(Elements);
