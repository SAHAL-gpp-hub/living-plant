'use strict';
/**
 * show-ip.js — prints this machine's LAN IPv4 address.
 * Use this IP in firmware/living_plant_esp32/config.h so the ESP32 can connect to this server.
 */

const os = require('os');

function getLanIPv4Addresses() {
  const nets = os.networkInterfaces();
  const results = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      // Skip over non-IPv4 and internal (i.e. 127.0.0.1)
      if (net.family === 'IPv4' && !net.internal) {
        results.push({ name, address: net.address, isLinkLocal: net.address.startsWith('169.254.') });
      }
    }
  }

  // Sort so routable addresses come first, en0 prioritized
  results.sort((a, b) => {
    if (a.name === 'en0' && b.name !== 'en0') return -1;
    if (b.name === 'en0' && a.name !== 'en0') return 1;
    if (!a.isLinkLocal && b.isLinkLocal) return -1;
    if (a.isLinkLocal && !b.isLinkLocal) return 1;
    return a.name.localeCompare(b.name);
  });

  return results;
}

const addresses = getLanIPv4Addresses();

console.log('── Living Plant: Local Network IP ──────────────────');
if (addresses.length === 0) {
  console.log('⚠️  No active LAN IPv4 address found.');
  console.log('   Ensure your computer is connected to the same Wi-Fi as your ESP32.');
} else {
  console.log('Detected LAN IPv4 address(es):');
  for (const item of addresses) {
    const note = item.isLinkLocal ? ' (link-local / self-assigned)' : '';
    console.log(`  • ${item.name}: ${item.address}${note}`);
  }

  const primary = addresses.find(a => !a.isLinkLocal) || addresses[0];
  console.log('\n👉 Put this in firmware/living_plant_esp32/config.h:');
  console.log(`   #define SERVER_HOST "${primary.address}"`);
}
console.log('────────────────────────────────────────────────────');
