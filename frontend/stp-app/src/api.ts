import axios from 'axios';

// Dynamic Host Resolution:
// Both Docker Nginx and Vite dev server already proxy '/api' to the backend container/service!
// Returning '' (relative path) ensures all requests use the proxy, avoiding host port conflicts
// (such as host port 8001 being occupied by other services).
const getApiBaseUrl = (port: string) => {
  if (typeof window !== 'undefined') {
    return '';
  }
  return `http://localhost:${port}`;
};

// ── Frappe API (Auth + Admin Config: Users, Devices, Tanks, Motors) ─────────
export const FrappeAPI = axios.create({
  baseURL: getApiBaseUrl('8000'),
  timeout: 2500, // 2.5s timeout: if Frappe port 8000 is unreachable, fail fast & login instantly
  withCredentials: true,  // uses Frappe session cookie
});

// Auto-attach Frappe CSRF Token from cookie or localStorage if present
FrappeAPI.interceptors.request.use(config => {
  const token = localStorage.getItem('frappe_csrf_token');
  if (token) {
    config.headers['X-Frappe-CSRF-Token'] = token;
  } else {
    const match = document.cookie.match(new RegExp('(^| )csrf_token=([^;]+)'));
    if (match) {
      config.headers['X-Frappe-CSRF-Token'] = decodeURIComponent(match[2]);
    }
  }
  return config;
});

// ── FastAPI (Telemetry only: Nimblevision real-time data) ────────────────────
export const TelemetryAPI = axios.create({
  baseURL: getApiBaseUrl('8001'),  // FastAPI dynamically targeting host on port 8001
  timeout: 15000,
});

TelemetryAPI.interceptors.request.use(config => {
  const token = localStorage.getItem('stp_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ── Frappe Auth helpers ───────────────────────────────────────────────────────
export const frappeLogin = async (usr: string, pwd: string) => {
  const { data } = await FrappeAPI.post('/api/method/login', { usr, pwd });
  if (data.csrf_token) {
    FrappeAPI.defaults.headers.common['X-Frappe-CSRF-Token'] = data.csrf_token;
    localStorage.setItem('frappe_csrf_token', data.csrf_token);
  }
  return data;
};

export const frappeLogout = async () => {
  await FrappeAPI.get('/api/method/logout');
};

export const frappeGetCurrentUser = async () => {
  const { data } = await FrappeAPI.get('/api/method/frappe.auth.get_logged_user');
  return data.message as string;  // returns username string
};

// ── Frappe Layout API ─────────────────────────────────────────────────────────
export const frappeGetLayout = async () => {
  const { data } = await FrappeAPI.get('/api/method/stp_app.api.layout.get_user_layout');
  return data.message;
};

// ── Frappe DocType CRUD helpers  ─────────────────────────────────────────────
export const frappeGetList = async (doctype: string, fields?: string[], filters?: any) => {
  const params: any = { fields: JSON.stringify(fields || ['name']), limit_page_length: 200 };
  if (filters) params.filters = JSON.stringify(filters);
  const { data } = await FrappeAPI.get('/api/resource/' + encodeURIComponent(doctype), { params });
  return data.data || [];
};

export const frappeCreate = async (doctype: string, payload: object) => {
  const { data } = await FrappeAPI.post('/api/resource/' + doctype, payload);
  return data.data;
};

export const frappeUpdate = async (doctype: string, name: string, payload: object) => {
  const { data } = await FrappeAPI.put(`/api/resource/${doctype}/${name}`, payload);
  return data.data;
};

export const frappeDelete = async (doctype: string, name: string) => {
  await FrappeAPI.delete(`/api/resource/${doctype}/${name}`);
};

// ── Centralized Server Config Helpers (Port 8001 Cross-Browser Sync) ─────────
export const getCentralDevices = async () => {
  try {
    const { data } = await TelemetryAPI.get('/api/config/devices');
    return data;
  } catch {
    return null;
  }
};

export const saveCentralDevices = async (devices: any[]) => {
  try {
    await TelemetryAPI.post('/api/config/devices', devices);
  } catch {}
};

export const getCentralTanks = async () => {
  try {
    const { data } = await TelemetryAPI.get('/api/config/tanks');
    return data;
  } catch {
    return null;
  }
};

export const saveCentralTanks = async (tanks: any[]) => {
  try {
    await TelemetryAPI.post('/api/config/tanks', tanks);
  } catch {}
};

export const getCentralMotors = async () => {
  try {
    const { data } = await TelemetryAPI.get('/api/config/motors');
    return data;
  } catch {
    return null;
  }
};

export const saveCentralMotors = async (motors: any[]) => {
  try {
    await TelemetryAPI.post('/api/config/motors', motors);
  } catch {}
};

export const getCentralUsers = async () => {
  try {
    const { data } = await TelemetryAPI.get('/api/config/users');
    return data;
  } catch {
    return null;
  }
};

export const saveCentralUsers = async (users: any[]) => {
  try {
    await TelemetryAPI.post('/api/config/users', users);
  } catch {}
};

export const getCentralMotorSpecs = async () => {
  try {
    const { data } = await TelemetryAPI.get('/api/config/motor-specs');
    return data;
  } catch {
    return null;
  }
};

export const saveCentralMotorSpecs = async (specsMap: any) => {
  try {
    await TelemetryAPI.post('/api/config/motor-specs', specsMap);
  } catch {}
};

export const getCentralServiceLogs = async () => {
  try {
    const { data } = await TelemetryAPI.get('/api/config/motor-service-logs');
    return data;
  } catch {
    return null;
  }
};

export const saveCentralServiceLogs = async (logsMap: any) => {
  try {
    await TelemetryAPI.post('/api/config/motor-service-logs', logsMap);
  } catch {}
};

export const getCentralPlantReplacements = async () => {
  try {
    const { data } = await TelemetryAPI.get('/api/config/plant-replacements');
    return data;
  } catch {
    return null;
  }
};

export const saveCentralPlantReplacements = async (replacements: any[]) => {
  try {
    await TelemetryAPI.post('/api/config/plant-replacements', replacements);
  } catch {}
};

export const getElectricalTelemetry = async (deviceId: string, meterId?: string): Promise<any> => {
  const mIdStr = meterId || "2";
  const url = `/api/telemetry/electrical/${deviceId}?meter_id=${mIdStr}`;
  try {
    const { data } = await TelemetryAPI.get(url, { timeout: 8000 });
    if (data && data.has_data !== false) {
      const payload = data.data || data;
      if (payload && (payload.v_ll != null || payload.total_kw != null || payload.i_avg != null)) {
        return {
          status: data.status || "success",
          timestamp: data.timestamp || payload.timestamp || new Date().toISOString(),
          has_data: true,
          meter_id: data.meter_id || payload.meter_id || mIdStr,
          ...payload
        };
      }
    }
  } catch (e) {
    console.warn(`Electrical telemetry fetch notice for ${deviceId}:`, e);
  }

  return null;
};

export const getElectricalTelemetryHistory = async (
  deviceId: string,
  meterId: string,
  timeRange: string,
  startDate?: string,
  endDate?: string
): Promise<any[]> => {
  try {
    const params = new URLSearchParams({ meter_id: meterId, time_range: timeRange });
    if (startDate) params.set('start_date', startDate);
    if (endDate) params.set('end_date', endDate);
    const { data } = await TelemetryAPI.get(
      `/api/telemetry/electrical/${encodeURIComponent(deviceId)}/history?${params.toString()}`,
      { timeout: 30000 }
    );
    return Array.isArray(data?.samples) ? data.samples : [];
  } catch (error) {
    console.warn(`Electrical history fetch notice for ${deviceId}:`, error);
    throw error;
  }
};

export const getElectricalMeters = async (deviceId: string): Promise<any> => {
  const plantMetersMap: Record<string, string[]> = {
    "350435032683868": ["2", "3", "4"],
    "350435032680674": ["2", "3"],
    "350435032689659": ["2", "3"],
    "350435032681912": ["3", "2"],
    "98203928": ["1"]
  };
  const defaults = plantMetersMap[deviceId];

  try {
    const { data } = await TelemetryAPI.get(`/api/telemetry/electrical/${deviceId}/meters`, { timeout: 3500 });
    if (data && data.meters && data.meters.length > 0) {
      if (defaults) {
        return Array.from(new Set([...defaults, ...data.meters.map(String)]));
      }
      return data.meters;
    }
  } catch {}
  
  return defaults || ["2", "3"];
};

export const getTariffConfig = async (deviceId: string) => {
  try {
    const { data } = await TelemetryAPI.get(`/api/config/tariff/${deviceId}`);
    if (data && data.data) {
      return data.data;
    }
  } catch {}
  return { tariff_rate: 7.50, sanctioned_load: 50.0, demand_charge: 275.0, duty_rate: 7.5 };
};

export const saveTariffConfig = async (payload: any) => {
  try {
    const { data } = await TelemetryAPI.post('/api/config/tariff', payload);
    return data;
  } catch {}
  return null;
};

export const getReportData = async (deviceId: string, period: string, startDate?: string, endDate?: string) => {
  try {
    const params: any = { device_id: deviceId, period };
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    const { data } = await TelemetryAPI.get('/api/reports/telemetry', { params });
    if (data && data.status === 'success') {
      return data;
    }
  } catch {}
  return null;
};

export const getWaterQualityTelemetry = async (): Promise<any> => {
  try {
    const { data } = await TelemetryAPI.get('/api/water_quality/telemetry');
    if (data) return data;
  } catch {}
  return null;
};

export default FrappeAPI;

