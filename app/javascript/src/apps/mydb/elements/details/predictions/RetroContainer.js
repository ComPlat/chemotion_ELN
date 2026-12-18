import React, { Component } from 'react';
import { Button } from 'react-bootstrap';
import ReactFlow, {
  ReactFlowProvider, Controls, MiniMap, Background
} from 'reactflow';
import {
  PredictionHelp, PredictionLoading, PredictionToolbar, ensureMlCollection, PredictionNodeCache, CanvasFit
} from 'src/apps/mydb/elements/details/predictions/PredictionUI';
import DropTargetMolecule from 'src/apps/mydb/elements/details/predictions/dragNdrop';
import {
  PredictionLegend, PredictionFlowContext, retroNodeTypes
} from 'src/apps/mydb/elements/details/predictions/PredictionNodes';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import { StoreContext, rootStore } from 'src/stores/mobx/RootStore';
import Reaction from 'src/models/Reaction';
import RetroActions from 'src/stores/alt/actions/RetroActions';
import RetroStore from 'src/stores/alt/stores/RetroStore';
import RetroSettings, { RETRO_DEFAULT_SETTINGS } from 'src/apps/mydb/elements/details/predictions/RetroSettings';

const FIT_VIEW_OPTIONS = { padding: 0.15, minZoom: 0.7, maxZoom: 1 };

class RetroContainer extends Component {
  // The MobX root store, used to reload the sidebar collection tree.
  static contextType = StoreContext;

  constructor(props) {
    super(props);
    this.initialState = {
      sample: {},
      reaction: {
        reaction_obj: null, reactants: [], reagents: [], products: []
      },
      // Selection is kept by node id so it survives expanding and folding.
      selectedId: null,
      nodes: [],
      edges: [],
      loading: false,
      success: false
    };
    this.state = { ...this.initialState, settings: RETRO_DEFAULT_SETTINGS, settingsOpen: false };

    // One stable value, so the boxes do not re-render on every container render.
    this.treeActions = {
      onExpand: (node) => this.expandNode(node),
      onToggleFold: (id) => {
        this.foldAnchor = this.state.nodes.find((node) => node.id === id);
        RetroActions.toggleFold(id);
      },
    };
    this.nodeCache = new PredictionNodeCache();
    this.flow = null;
    this.canvasFit = new CanvasFit(() => this.flow, FIT_VIEW_OPTIONS);
    this.handleNodesChange = (changes) => {
      this.nodeCache.onNodesChange(changes);
      this.canvasFit.onNodesChange(changes);
    };
    this.foldAnchor = null;
  }

  componentDidMount() {
    this.storeListener = RetroStore.listen(this.handleStoreChange);
    this.setState(RetroStore.getState());
  }

  componentDidUpdate(prevProps, prevState) {
    if (!this.foldAnchor || prevState.nodes === this.state.nodes) return;
    const before = this.foldAnchor.position;
    const after = this.state.nodes.find((node) => node.id === this.foldAnchor.id)?.position;
    this.foldAnchor = null;
    if (!after || !this.flow) return;
    // Keep the clicked box where it was on screen while the tree re-lays out around it.
    const { x, y, zoom } = this.flow.getViewport();
    this.flow.setViewport({ x: x - (after.x - before.x) * zoom, y: y - (after.y - before.y) * zoom, zoom });
  }

  componentWillUnmount() {
    if (this.storeListener) {
      this.storeListener(); // Unsubscribe the listener
    }
  }

  handleStoreChange = (newState) => {
    this.setState(newState);
  };

  clickToReset = () => {
    this.setState(this.initialState);
    RetroActions.resetTree();
    this.nodeCache.clear();
  };

  changeSettings = (change) => this.setState(({ settings }) => ({ settings: { ...settings, ...change } }));

  resetSettings = () => this.setState({ settings: RETRO_DEFAULT_SETTINGS });

  toggleSettings = () => this.setState(({ settingsOpen }) => ({ settingsOpen: !settingsOpen }));

  getSelectedNode = () => (
    this.state.nodes.find((node) => node.id === this.state.selectedId) || {}
  );

  // Saves always go to the user's MLGenerated collection (created on first save).
  handleMoleculeSave = () => {
    const selectedNode = this.getSelectedNode();
    if (!selectedNode.data?.smiles || selectedNode.type === 'reaction') {
      rootStore.notificationsStore.add({ message: 'Select a Molecule Node', level: 'error' });
      return;
    }
    ensureMlCollection(this.context?.collections)
      .then((collection) => RetroActions.handleCreateMolecule(collection, selectedNode.data.smiles))
      .catch(() => {}); // already reported by ensureMlCollection
  };

  handleReactionSave = () => {
    const selectedNode = this.getSelectedNode();

    if (selectedNode.type !== 'reaction') {
      rootStore.notificationsStore.add({
        message: 'Select a Reaction Node',
        level: 'error'
      });
      return;
    }

    ensureMlCollection(this.context?.collections)
      .then((collection) => this.saveReaction(collection, selectedNode.data))
      .catch(() => {}); // already reported by ensureMlCollection
  };

  // Every material is created as a new sample in `collection`, the product
  // included, so the saved reaction is complete within MLGenerated.
  saveReaction = (collection, reactionData) => {
    RetroActions.handleReactionReset();

    const [reactants = '', products = ''] = reactionData.smiles.split('>>');
    const reagents = reactionData.necessary_reagent || '';

    const materials = { starting_materials: [], reagents: [], products: [] };
    const entries = [
      ['starting_materials', reactants, 'reactant'],
      ['reagents', reagents, 'reagent'],
      ['products', products, 'product'],
    ].flatMap(([group, smilesString, sampleType]) => (
      smilesString ? smilesString.split('.').map((smiles) => ({ group, smiles, sampleType })) : []
    ));

    // One at a time: samples created in parallel get the same short label.
    entries.reduce((chain, { group, smiles, sampleType }) => chain
      .then(() => RetroActions.createSampleforReaction(collection, smiles, sampleType))
      .then((sample) => { if (sample) materials[group].push(sample); }), Promise.resolve())
      .then(() => ElementActions.createReaction(Object.assign(Reaction.buildEmpty(collection.id), materials)))
      .then((created) => {
        ElementActions.refreshElements('sample');
        if (!created) return;
        rootStore.notificationsStore.add({
          message: `Reaction ${created.short_label} saved to "${collection.label}"`,
          level: 'success'
        });
      });
  };

  handleNodeSelect = (event, node) => {
    this.setState({ selectedId: node.id });
  };

  // Double-click finds precursors for a molecule, or hides / shows the branch
  // of one that was already expanded.
  handleNodeDoubleClick = (event, node) => {
    if (node.type !== 'custom') return;
    if (node.data.expanded) {
      RetroActions.toggleFold(node.id);
    } else {
      this.expandNode(node);
    }
  };

  handleChange = (event) => {
    this.setState({ loading: true, selectedId: null });
    this.nodeCache.clear();
    RetroActions.handleDrop(event, this.state.settings);
  };

  handleNodeExpand = () => {
    this.expandNode(this.getSelectedNode());
  };

  expandNode = (node) => {
    if (node?.type !== 'custom') {
      rootStore.notificationsStore.add({
        message: 'Select a Molecule Node',
        level: 'error'
      });
      return;
    }
    this.setState({ loading: true, selectedId: node.id });
    RetroActions.handleNodeExpand(node, this.state.settings);
  };

  render() {
    const {
      nodes, edges, selectedId, loading, success, settings, settingsOpen
    } = this.state;
    const selectedType = this.getSelectedNode().type;
    const isMoleculeSelected = selectedType === 'custom' || selectedType === 'root';
    // reactflow draws its selection from the nodes; mark the chosen one.
    const shownNodes = this.nodeCache.shownNodes(nodes, selectedId);

    return (
      <div className="prediction-tab">
        {loading && <PredictionLoading label="Searching retrosynthesis tree…" />}
        {!loading && (
          <>
            <PredictionHelp
              details="Use + (or double-click a molecule) to find its precursors, and the arrow to hide or show a
                branch. Hover a box for details. Everything is saved to your MLGenerated collection (created on
                first save)."
            >
              1. Drop a molecule → 2. Click a molecule or reaction → 3. Save it, or Expand Molecule
            </PredictionHelp>
            <RetroSettings
              open={settingsOpen}
              onToggle={this.toggleSettings}
              settings={settings}
              onChange={this.changeSettings}
              onReset={this.resetSettings}
            />
            <div className="dropzone">
              <DropTargetMolecule onChange={this.handleChange} />
            </div>
            <PredictionToolbar>
              <Button
                variant="outline-primary"
                size="sm"
                onClick={this.handleMoleculeSave}
                title="Save the selected molecule to the MLGenerated collection"
                disabled={!success || !isMoleculeSelected}
              >
                <i className="fa fa-floppy-o me-1" aria-hidden="true" />
                Save Molecule
              </Button>
              <Button
                variant="outline-primary"
                size="sm"
                onClick={this.handleReactionSave}
                title="Save the selected reaction to the MLGenerated collection"
                disabled={selectedType !== 'reaction'}
              >
                <i className="fa fa-floppy-o me-1" aria-hidden="true" />
                Save Reaction
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={this.handleNodeExpand}
                title="Find precursors for the selected molecule"
                disabled={selectedType !== 'custom'}
              >
                <i className="fa fa-sitemap me-1" aria-hidden="true" />
                Expand Molecule
              </Button>
              <Button variant="outline-secondary" size="sm" className="ms-auto" onClick={this.clickToReset}>
                <i className="fa fa-eraser me-1" aria-hidden="true" />
                Reset
              </Button>
            </PredictionToolbar>
            <div className="prediction-flow" ref={this.canvasFit.boxRef}>
              <PredictionFlowContext.Provider value={this.treeActions}>
                <ReactFlowProvider>
                  <ReactFlow
                    nodes={shownNodes}
                    edges={edges}
                    nodeTypes={retroNodeTypes}
                    nodeOrigin={[0, 0.5]}
                    onNodesChange={this.handleNodesChange}
                    onInit={(instance) => { this.flow = instance; }}
                    nodesDraggable={false}
                    nodesConnectable={false}
                    zoomOnDoubleClick={false}
                    onNodeClick={this.handleNodeSelect}
                    onNodeDoubleClick={this.handleNodeDoubleClick}
                    onPaneClick={() => this.setState({ selectedId: null })}
                    fitView
                    fitViewOptions={FIT_VIEW_OPTIONS}
                    minZoom={0.1}
                  >
                    <MiniMap minZoom={0.3} />
                    <Controls />
                    <Background id="retro" color="#aaa" gap={16} />
                  </ReactFlow>
                </ReactFlowProvider>
              </PredictionFlowContext.Provider>
              {nodes.length > 0 && <PredictionLegend variant="retro" />}
            </div>
          </>
        )}
      </div>
    );
  }
}

export default RetroContainer;
