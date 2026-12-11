import { useEffect, useState } from 'react';

const QUERY = '(max-width: 700px)';

/** True on phone-size screens. */
export default function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia?.(QUERY).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(QUERY);
    if (!mq) return;
    const on = () => setMobile(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
}
