// Start file for cPanel, Plesk and other panels that run Node apps with Passenger.
process.chdir(__dirname);
import("./server/index.ts").catch((e) => { console.error(e); process.exit(1); });
