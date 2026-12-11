import { useEffect, useState } from 'react';

export function useCountdown(initialSeconds: number): number {
  const [remaining, setRemaining] = useState(Math.max(0, Math.floor(initialSeconds)));

  useEffect(() => {
    setRemaining(Math.max(0, Math.floor(initialSeconds)));
    if (initialSeconds <= 0) return;

    const timer = setInterval(() => {
      setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [initialSeconds]);

  return remaining;
}
