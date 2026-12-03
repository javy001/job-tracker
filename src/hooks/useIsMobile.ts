import React from 'react';

// Phones show two days at a time (like Calendar's 2-day view) instead of the workweek
const MOBILE_QUERY = '(max-width: 639px)';

export const useIsMobile = () => {
  const [isMobile, setIsMobile] = React.useState(() => window.matchMedia(MOBILE_QUERY).matches);
  React.useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return isMobile;
};
