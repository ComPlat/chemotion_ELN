import React from 'react';

import BaseNavigation from 'src/components/navigation/BaseNavigation';
import WelcomeMessage from 'src/apps/home/WelcomeMessage';
import WorkshopGuideInline from 'src/components/workshopGuide/WorkshopGuideInline';
import ErrorBoundary from 'src/components/common/ErrorBoundary';

const Home = () => (
    <div>
      <BaseNavigation />
      <ErrorBoundary>
        <WelcomeMessage />
        <WorkshopGuideInline />
      </ErrorBoundary>
    </div>
  );

export default Home;
