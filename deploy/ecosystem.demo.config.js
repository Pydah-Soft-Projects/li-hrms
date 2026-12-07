const path = require('path');

// Load backend/.env so DEMO_MONGODB_URI is read automatically without duplicating secrets
try {
  require('../backend/node_modules/dotenv').config({
    path: path.join(__dirname, '../backend/.env'),
  });
} catch {
  try {
    require('dotenv').config({ path: path.join(__dirname, '../backend/.env') });
  } catch {
    // Fallback to shell environment variables if dotenv is unavailable
  }
}

if (!process.env.DEMO_MONGODB_URI) {
  console.warn('⚠️  DEMO_MONGODB_URI is not set in backend/.env or shell; falling back to localhost/hrms_demo');
}

/**
 * PM2 Ecosystem config for running the isolated Demo Backend on the same Linux instance
 * alongside Production Frontend (port 3000) and Production Backend (port 5000).
 *
 * Usage:
 *   pm2 start deploy/ecosystem.demo.config.js
 *   pm2 save
 */
module.exports = {
  apps: [
    {
      name: 'li-hrms-demo-backend',
      cwd: './backend',
      script: 'server.js',
      node_args: '--max-old-space-size=2048',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      env: {
        NODE_ENV: 'production',
        PORT: 5001,
        MONGODB_URI: process.env.DEMO_MONGODB_URI || 'mongodb://localhost:27017/hrms_demo',
        // Isolate demo sessions and BullMQ queues from production (Redis DB 0)
        REDIS_DB: 1,
        FRONTEND_URL: 'https://hrms-demo.campo.co.in',
        BACKEND_PUBLIC_URL: 'https://hrms-demo.campo.co.in',
      },
    },
  ],
};
