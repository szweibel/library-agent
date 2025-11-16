#!/usr/bin/env node
import { execSync } from 'child_process';

const PORTS = [3001, 5173];

console.log('🧹 Cleaning up old development processes...\n');

for (const port of PORTS) {
  try {
    // Find process using the port
    const result = execSync(`lsof -ti :${port}`, { encoding: 'utf8' }).trim();

    if (result) {
      const pids = result.split('\n');
      console.log(`Port ${port}: Found ${pids.length} process(es)`);

      for (const pid of pids) {
        try {
          process.kill(parseInt(pid), 'SIGTERM');
          console.log(`  ✓ Killed PID ${pid}`);
        } catch (err) {
          console.log(`  ✗ Could not kill PID ${pid}: ${err.message}`);
        }
      }
    } else {
      console.log(`Port ${port}: Clean ✓`);
    }
  } catch (err) {
    // lsof returns exit code 1 when no processes found
    console.log(`Port ${port}: Clean ✓`);
  }
}

console.log('\n✅ Ready to start development servers!\n');
