import React from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppLayout } from './components/AppLayout';
import { JobsTable } from './components/JobsTable';
import { MetricCards } from './components/MetricCards';
import { metricFilters, type MetricFilter } from './metricFilters';
import { PipelineTimeline } from './components/PipelineTimeline';
import { PipelineSankey } from './components/PipelineSankey';
import { WeekCalendar } from './components/WeekCalendar';
import { PendingFollowUps } from './components/PendingFollowUps';
import { Flashcards } from './components/Flashcards';

// The metric cards filter the table below them, so they share a page
function ApplicationsPage() {
  const [metricFilter, setMetricFilter] = React.useState<MetricFilter | null>(null);
  return (
    <>
      <MetricCards filter={metricFilter} onFilterChange={setMetricFilter} />
      <JobsTable filter={metricFilter ? metricFilters[metricFilter] : undefined} />
    </>
  );
}

function FlashcardsPage() {
  return (
    <div className="overflow-hidden rounded-lg border bg-card text-card-foreground max-md:-mx-4 max-md:-mt-4 max-md:rounded-none max-md:border-0 max-md:bg-transparent">
      <Flashcards />
    </div>
  );
}

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/calendar" replace />} />
        <Route path="applications" element={<ApplicationsPage />} />
        <Route path="calendar" element={<WeekCalendar />} />
        <Route path="follow-ups" element={<PendingFollowUps />} />
        <Route path="timeline" element={<PipelineTimeline />} />
        <Route path="pipeline" element={<PipelineSankey />} />
        <Route path="flashcards" element={<FlashcardsPage />} />
        <Route path="*" element={<Navigate to="/calendar" replace />} />
      </Route>
    </Routes>
  );
}

export default App;
