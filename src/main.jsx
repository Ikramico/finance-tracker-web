import { createRoot } from 'react-dom/client';
import './style.css';
import { initPalette } from './lib/theme.js';
import App from './App.jsx';

initPalette(); // chart colours are read from the CSS tokens once the stylesheet is in
createRoot(document.getElementById('root')).render(<App />);
