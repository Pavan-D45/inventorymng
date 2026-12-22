/**
 * Turns a specific warning into a test failure.
 *
 * "Calling client.query() when the client is already executing a query" means
 * code ran two queries at once on ONE connection, which is what happens if you
 * use Promise.all inside a database transaction. The driver tolerates it today
 * but will refuse it in pg 9, so we treat it as a bug now.
 */
process.on('warning', (warning) => {
  if (warning.name === 'DeprecationWarning' && /client\.query\(\)/.test(warning.message)) {
    throw new Error(
      `Parallel queries on one connection (Promise.all inside a transaction?): ${warning.message}`,
    );
  }
});
