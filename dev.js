// Local development server: serves public/ and the API on http://localhost:3000
// Run with: bun dev.js   (bun reads .env by itself; with Node 20.12+ this file loads it)
const path = require('path');
const express = require('express');
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* .env missing or already loaded */ }
const api = require('./api/index.js');

const app = express();
app.use((req, res, next) => (req.path.startsWith('/api') ? api(req, res, next) : next()));
app.use(express.static(path.join(__dirname, 'public')));
const port = process.env.PORT || 3000;
app.listen(port, () => console.log('Finance Tracker running at http://localhost:' + port));
