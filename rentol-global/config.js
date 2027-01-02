// Where the franchise and hire-a-driver forms send their entries.
// On this computer it uses the local backend; on rentolglobal.com, that site's own API.
const API_BASE = ['localhost', '127.0.0.1'].includes(location.hostname)
  ? 'http://127.0.0.1:4010/api/v1'
  : '/api/v1';
