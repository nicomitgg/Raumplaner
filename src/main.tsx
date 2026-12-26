import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useStore } from './store/useStore';
import { Editor } from './ui/Editor';
import { Home } from './ui/Home';
import './style.css';

function Toast() {
  const toast = useStore((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => useStore.setState({ toast: null }), toast.error ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);
  return toast && <div className={toast.error ? 'toast error' : 'toast'} role={toast.error ? 'alert' : 'status'}>{toast.text}</div>;
}

function App() {
  const open = useStore((s) => !!s.project);
  return <>{open ? <Editor /> : <Home />}<Toast /></>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
