import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Safely override window.alert to prevent uncaught exceptions in sandboxed environments
try {
  const originalAlert = window.alert;
  window.alert = (msg) => {
    try {
      originalAlert(msg);
    } catch (e) {
      console.warn("window.alert blocked, message was:", msg, e);
    }
  };
} catch (_) {}

// Safely override window.confirm to prevent uncaught exceptions in sandboxed environments
try {
  const originalConfirm = window.confirm;
  window.confirm = (msg) => {
    try {
      return originalConfirm(msg);
    } catch (e) {
      console.warn("window.confirm blocked, message was:", msg, e);
      return true; // fallback to true to allow user flow to proceed safely
    }
  };
} catch (_) {}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

