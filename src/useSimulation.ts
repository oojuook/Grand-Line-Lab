import {useEffect, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {configError, type Config} from './engine';
import {errorMessage, runSimulation, type SimResult} from './api';

// Paid runs are produced by the server route only. There is no local engine or
// worker fallback: without an entitled response the UI shows no numbers.
export function useSimulation(user: User | null) {
  const abort = useRef<AbortController | null>(null);
  const [result, setResult] = useState<SimResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(0);

  const cancel = () => {
    abort.current?.abort();
    abort.current = null;
    setRunning(false);
    setDone(0);
  };
  useEffect(() => () => abort.current?.abort(), []);

  const clearError = () => setError('');

  const run = async (config: Config) => {
    const problem = configError(config);
    if (problem) { setError(problem); return; }
    if (!user) { setError('Sign in with an active plan to run the simulation.'); return; }
    cancel();
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setError('');
    setDone(0);
    try {
      const response = await runSimulation(user, config, controller.signal);
      if (abort.current !== controller) return;
      setResult({...response.result, runId: response.runId, exact: response.exact});
      setDone(response.result.n);
    } catch (cause) {
      if (abort.current !== controller) return;
      if ((cause as {name?: string}).name === 'AbortError') return;
      setError(errorMessage(cause));
      setResult(null);
    } finally {
      if (abort.current === controller) { abort.current = null; setRunning(false); }
    }
  };

  return {result, running, done, error, run, cancel, clearError};
}
