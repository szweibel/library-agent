#!/bin/bash

# Development script for library-agent
# Runs both backend and frontend concurrently

set -e

echo "🚀 Starting Library Agent development servers..."

# Cleanup function
cleanup() {
  echo ""
  echo "🛑 Shutting down development servers..."
  kill $(jobs -p) 2>/dev/null || true
  exit 0
}

# Trap signals for cleanup
trap cleanup SIGINT SIGTERM

# Start backend
echo "📦 Starting backend (port 3001)..."
cd packages/backend
npm run dev &
BACKEND_PID=$!

# Start frontend
echo "🎨 Starting frontend (port 5173)..."
cd ../frontend
npm run dev &
FRONTEND_PID=$!

echo ""
echo "✅ Development servers started!"
echo "   Backend:  http://localhost:3001"
echo "   Frontend: http://localhost:5173"
echo ""
echo "Press Ctrl+C to stop both servers"

# Wait for both processes
wait
