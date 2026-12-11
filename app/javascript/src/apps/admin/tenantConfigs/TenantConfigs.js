import React, { useContext, useEffect } from 'react';
import {
  Alert, Button, Col, Container, Nav, Row, Spinner
} from 'react-bootstrap';
import { observer } from 'mobx-react';

import TenantConfigSectionPane from 'src/apps/admin/tenantConfigs/TenantConfigSectionPane';
import { StoreContext } from 'src/stores/mobx/RootStore';

const TenantConfigs = () => {
  const { tenantConfigItemsStore } = useContext(StoreContext);
  const section = tenantConfigItemsStore.currentSection;

  useEffect(() => {
    tenantConfigItemsStore.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tenantSectionsLinks = () => tenantConfigItemsStore.sectionNames.map((name) => {
    const selected = name === tenantConfigItemsStore.selectedSection;

    return (
      <Nav.Link
        key={name}
        active={selected}
        onClick={() => tenantConfigItemsStore.selectSection(name)}
        className={`w-100 px-3 py-2 rounded mb-1 ${selected ? 'bg-primary text-white' : 'bg-light text-dark'}`}
      >
        {name.replaceAll('_', ' ')}
      </Nav.Link>
    );
  });

  return (
    <Container fluid className="d-flex flex-column py-3 px-4 h-100">
      <h4 className="m-0 mb-3">Tenant Configs</h4>
      <p className="text-muted">
        Effective configuration per section.
      </p>
      {tenantConfigItemsStore.loading && (
        <div className="text-muted">
          <Spinner animation="border" size="sm" className="me-2" />
          Loading config …
        </div>
      )}
      {tenantConfigItemsStore.loadError && (
        <Alert variant="danger" className="d-flex align-items-center">
          <span>The configs could not be loaded.</span>
          <Button variant="danger" size="md" className="ms-3" onClick={() => tenantConfigItemsStore.load()}>
            Retry
          </Button>
        </Alert>
      )}
      {!tenantConfigItemsStore.loading && !tenantConfigItemsStore.loadError && (
        <Row className="flex-grow-1 mt-2">
          <Col xs={4} md={3} xl={2} className="d-flex flex-column h-100 border-end pe-2">
            <Nav variant="pills" className="tenant-configs-nav">
              {tenantSectionsLinks()}
            </Nav>
          </Col>
          <Col xs={8} md={9} xl={10} className="h-100">
            {section && (
              <TenantConfigSectionPane
                key={section.name}
                sectionName={section.name}
                entries={section.entries.slice()}
                onSave={(values) => tenantConfigItemsStore.save(section.name, values)}
              />
            )}
          </Col>
        </Row>
      )}
    </Container>
  );
};

export default observer(TenantConfigs);
