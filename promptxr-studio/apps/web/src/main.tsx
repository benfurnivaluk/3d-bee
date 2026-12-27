import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Editor } from './Editor.tsx';
import { CreatePage, Dashboard, Shell } from './Home.tsx';
import { InstallPage } from './Install.tsx';
import { SharePage } from './Preview.tsx';
import { Link } from './ui.tsx';
import './style.css';

function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => { const f = () => setPath(location.pathname); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  const [, page, id] = path.split('/');
  if (!page) return <Dashboard />;
  if (page === 'new') return <CreatePage />;
  if (page === 'install') return <InstallPage />;
  if (page === 'p' && id) return <Editor key={id} id={id} />;
  if (page === 'share' && id) return <SharePage token={id} />;
  return <Shell><h1>This page does not exist</h1><Link to="/">Go to your projects</Link></Shell>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
