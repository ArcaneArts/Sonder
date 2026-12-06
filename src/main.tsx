import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, Feather, FolderPlus } from 'lucide-react';
import { entries, filename, library, mkdir, read, write } from './files';
import { NameDialog } from './Dialog';
import './style.css';

let pending = Promise.resolve();
function App() {
  const [projects, setProjects] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [project, setProject] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('');
  async function openProject(path: string) {
    await pending;
    const text = await read(path + '/Chapter 1.md');
    setBody(text); setProject(path); localStorage.setItem('current', path);
  }
  useEffect(() => {
    void (async () => {
      const root = await library();
      const paths = (await entries(root)).filter(e => e.folder).map(e => root + '/' + e.name);
      setProjects(paths);
      const current = localStorage.getItem('current');
      if (current && paths.includes(current)) await openProject(current);
    })().catch(e => setStatus(String(e)));
  }, []);
  async function create(name: string) {
    const root = await library(), title = filename(name);
    if ((await entries(root)).some(e => e.name.toLowerCase() === title.toLowerCase())) throw Error('That project already exists.');
    const path = root + '/' + title;
    await mkdir(path); await write(path + '/Chapter 1.md', '');
    setProjects(p => [...p, path]); await openProject(path);
  }
  function edit(value: string) {
    setBody(value); setStatus('Saving…');
    const job = pending.then(() => write(project + '/Chapter 1.md', value));
    pending = job.catch(e => setStatus(String(e)));
    void job.then(() => setStatus('Saved')).catch(() => {});
  }
  return <main><aside><h2><Feather/> Sonder</h2><h3>Projects</h3>{projects.map(p => <button key={p} onClick={() => void openProject(p).catch(e => setStatus(String(e)))}><BookOpen/>{p.split('/').pop()}</button>)}
    <button onClick={() => setCreating(true)}><FolderPlus/>New project</button>
    {creating && <NameDialog title="New project" label="Project name" action="Create project" submit={create} close={() => setCreating(false)}/>}</aside>
    <section>{project ? <><small>{project.split('/').pop()}</small><h1>Chapter 1</h1><textarea aria-label="Chapter text" value={body} onChange={e => edit(e.target.value)}/></> : <h1>Your writing desk</h1>}<output>{status}</output></section></main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
