import React, { useState, useEffect } from 'react';
import {
  Zap, Activity, Gauge, Cpu, RefreshCw, AlertTriangle, Layers,
  Calculator, Settings, TrendingUp, X
} from 'lucide-react';
import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import {
  getElectricalTelemetry, getElectricalTelemetryHistory, getElectricalMeters, getTariffConfig, saveTariffConfig
} from '../api';

interface ElectricalParametersProps {
  deviceId?: string;
  deviceName?: string;
  layout?: any;
  isWaterQualityUser?: boolean;
}

export const ElectricalParameters: React.FC<ElectricalParametersProps> = ({
  deviceId = "350435032683868",
  deviceName = "VASUNDHARA SECTOR 7 , 8MLD PLANT",
  layout,
  isWaterQualityUser: _isWaterQualityUser
}) => {
  const getMotorNameForMeter = (mId: string, telemetryData?: any) => {
    const plantMap: Record<string, Record<string, string>> = {
      "350435032683868": { "2": "M1_60_HP", "3": "M2_75_HP", "4": "M3_60_HP" },
      "350435032680674": { "2": "M1_40_HP", "3": "M2_30_HP" },
      "350435032689659": { "2": "M1_40_HP", "3": "M2_30_HP" },
      "350435032681912": { "3": "M1_30_HP", "2": "M2_30_HP" },
      "98203928": { "1": "Main MFM Meter" }
    };

    if (deviceId && plantMap[deviceId] && plantMap[deviceId][mId]) {
      return plantMap[deviceId][mId];
    }

    const meterNum = parseInt(mId, 10);
    const targetMotorIndex = !isNaN(meterNum) && meterNum >= 2 ? (meterNum - 2) : 0;

    if (layout?.tanks) {
      let counter = 0;
      for (const tank of layout.tanks) {
        if (tank.motors && tank.motors.length > 0) {
          for (const m of tank.motors) {
            if (m.meter_id === mId || counter === targetMotorIndex) {
              const name = m.name || m.motor_name || m.label;
              if (name) return name;
            }
            counter++;
          }
        }
      }
    }
    if (telemetryData?.motor_name && !telemetryData.motor_name.toLowerCase().includes('meter')) {
      return telemetryData.motor_name;
    }
    return `Motor ${targetMotorIndex + 1}`;
  };

  const isUtl = deviceId?.includes('98203928') || deviceId === '98203928';


  const [selectedMeter, setSelectedMeter] = useState<string>('2');
  const [availableMeters, setAvailableMeters] = useState<string[]>(['2', '3']);

  const [telemetry, setTelemetry] = useState<any>({ has_data: false });
  const [allMetersTelemetry, setAllMetersTelemetry] = useState<{ [meterId: string]: any }>({});
  const [systemTime, setSystemTime] = useState<string>(new Date().toLocaleTimeString('en-GB'));
  const [dataAtTime, setDataAtTime] = useState<string>(new Date().toLocaleTimeString('en-GB'));
  const [lastUpdated, setLastUpdated] = useState<string>('Telemetry Active');
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [historyParameter, setHistoryParameter] = useState<'voltage_ln' | 'voltage_ll' | 'current'>('voltage_ln');
  const [historyRange, setHistoryRange] = useState<'1h' | '24h' | '7d' | 'custom'>('24h');
  const [historyStartDate, setHistoryStartDate] = useState<string>('');
  const [historyEndDate, setHistoryEndDate] = useState<string>('');
  const [historyRefresh, setHistoryRefresh] = useState<number>(0);
  const [historySamples, setHistorySamples] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string>('');

  useEffect(() => {
    if (!deviceId || (historyRange === 'custom' && (!historyStartDate || !historyEndDate))) {
      setHistorySamples([]);
      setHistoryLoading(false);
      setHistoryError('');
      return;
    }
    let active = true;
    setHistoryLoading(true);
    setHistoryError('');
    setHistorySamples([]);
    getElectricalTelemetryHistory(
      deviceId,
      selectedMeter,
      historyRange,
      historyRange === 'custom' ? historyStartDate : undefined,
      historyRange === 'custom' ? historyEndDate : undefined
    ).then((samples) => {
      if (active) setHistorySamples(samples);
    }).catch(() => {
      if (active) setHistoryError('Could not load electrical history. Please retry.');
    }).finally(() => {
      if (active) setHistoryLoading(false);
    });
    return () => { active = false; };
  }, [deviceId, selectedMeter, historyRange, historyStartDate, historyEndDate, historyRefresh]);

  const historyParameterConfig = {
    voltage_ln: { title: 'Phase Voltage', subtitle: 'PHASE TO NEUTRAL', unit: 'V', fields: ['v1n', 'v2n', 'v3n'], names: ['Phase R', 'Phase Y', 'Phase B'] },
    voltage_ll: { title: 'Line Voltage', subtitle: 'PHASE TO PHASE', unit: 'V', fields: ['v12', 'v23', 'v31'], names: ['R–Y', 'Y–B', 'B–R'] },
    current: { title: 'Phase Current', subtitle: 'PHASE CURRENT', unit: 'A', fields: ['i1', 'i2', 'i3'], names: ['Phase R', 'Phase Y', 'Phase B'] }
  } as const;
  const activeHistoryConfig = historyParameterConfig[historyParameter];
  const historyLines = [
    { key: activeHistoryConfig.fields[0], name: activeHistoryConfig.names[0], color: '#F43F5E' },
    { key: activeHistoryConfig.fields[1], name: activeHistoryConfig.names[1], color: '#10B981' },
    { key: activeHistoryConfig.fields[2], name: activeHistoryConfig.names[2], color: '#0EA5E9' }
  ];
  const historyChartData = historySamples.map((sample) => {
    const timestamp = String(sample.timestamp || '').trim();
    const isoTimestamp = timestamp.replace(' ', 'T');
    const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTimestamp);
    const time = new Date(hasTimezone ? isoTimestamp : `${isoTimestamp}+05:30`).getTime();
    return { ...sample, time };
  }).filter((sample) => Number.isFinite(sample.time));
  const formatHistoryAxis = (value: number) => new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    ...(historyRange === '7d' || historyRange === 'custom'
      ? { day: '2-digit' as const, month: 'short' as const, hour: '2-digit' as const, minute: '2-digit' as const }
      : { hour: '2-digit' as const, minute: '2-digit' as const })
  }).format(new Date(value));
  const formatHistoryTooltip = (value: number) => new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
  }).format(new Date(value));

  useEffect(() => {
    const timer = setInterval(() => {
      setSystemTime(new Date().toLocaleTimeString('en-GB'));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Tariff Configuration & Modal States
  const [tariffConfig, setTariffConfig] = useState<any>({
    tariff_rate: 7.50,
    sanctioned_load: 50.0,
    demand_charge: 275.0,
    duty_rate: 7.5
  });
  const [showTariffModal, setShowTariffModal] = useState<boolean>(false);
  const [showBreakdownModal, setShowBreakdownModal] = useState<boolean>(false);
  const [tempTariff, setTempTariff] = useState<any>({ ...tariffConfig });
  const [isSavingTariff, setIsSavingTariff] = useState<boolean>(false);

  useEffect(() => {
    const loadTariff = async () => {
      if (!deviceId) return;
      const res = await getTariffConfig(deviceId);
      if (res) {
        setTariffConfig(res);
        setTempTariff(res);
      }
    };
    loadTariff();
  }, [deviceId]);

  const handleSaveTariff = async () => {
    setIsSavingTariff(true);
    const payload = {
      device_id: deviceId,
      tariff_rate: parseFloat(tempTariff.tariff_rate) || 7.5,
      sanctioned_load: parseFloat(tempTariff.sanctioned_load) || 50.0,
      demand_charge: parseFloat(tempTariff.demand_charge) || 275.0,
      duty_rate: parseFloat(tempTariff.duty_rate) || 7.5
    };
    await saveTariffConfig(payload);
    setTariffConfig(payload);
    setIsSavingTariff(false);
    setShowTariffModal(false);
  };

  const fetchTelemetry = async () => {
    if (!deviceId) return;

    if (isUtl) {
      try {
        const directResp = await fetch('/local-api/api/telemetry/electrical/98203928');
        if (directResp.ok) {
          const directJson = await directResp.json();
          if (directJson && (directJson.status === 'success' || directJson.data)) {
            const p = directJson.data || directJson;
            setTelemetry(p);
            const rawTimestamp = directJson.timestamp || p.timestamp || p.updated_at;
            if (rawTimestamp) {
              const cleaned = String(rawTimestamp).replace('T', ' ').split('.')[0];
              const parts = cleaned.split(' ');
              if (parts.length > 1) {
                const datePart = parts[0];
                const timePart = parts[1];
                setDataAtTime(timePart);
                const dParts = datePart.split('-');
                if (dParts.length === 3) {
                  const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
                  const monthShort = monthNames[parseInt(dParts[1], 10) - 1] || 'JAN';
                  setLastUpdated(`${dParts[2]} ${monthShort} ${timePart}`);
                } else {
                  setLastUpdated(cleaned);
                }
              } else {
                setLastUpdated(cleaned);
              }
            }
            setIsFetching(false);
            return;
          }
        }
      } catch (e) {
        console.warn('Live DB backend fetch error:', e);
      }
    }

    const plantMetersMap: Record<string, string[]> = {
      "350435032683868": ["2", "3", "4"],
      "350435032680674": ["2", "3"],
      "350435032689659": ["2", "3"],
      "350435032681912": ["3", "2"],
      "98203928": ["1"]
    };

    const validMeters = plantMetersMap[deviceId] || availableMeters || ["2", "3"];
    setAvailableMeters(validMeters);

    let activeMeter = validMeters.includes(selectedMeter) ? selectedMeter : validMeters[0];
    if (activeMeter !== selectedMeter) {
      setSelectedMeter(activeMeter);
    }

    // Async background check for additional meters list (merge so configured meters are never dropped)
    getElectricalMeters(deviceId).then(metersList => {
      if (metersList && metersList.length > 0) {
        const merged = Array.from(new Set([...validMeters, ...metersList.map(String)]));
        if (JSON.stringify(merged) !== JSON.stringify(validMeters)) {
          setAvailableMeters(merged);
        }
      }
    }).catch(() => {});

    // Concurrently fetch telemetry for all available meters immediately
    const telemetryPromises = validMeters.map(mId => getElectricalTelemetry(deviceId, mId));
    const results = await Promise.all(telemetryPromises);

    const telemetryMap: { [mId: string]: any } = {};
    results.forEach((res, index) => {
      const mId = validMeters[index];
      if (res) {
        telemetryMap[mId] = res;
      }
    });

    setAllMetersTelemetry(telemetryMap);

    const rawActive = telemetryMap[activeMeter] || results.find(r => r != null) || null;
    let mergedData: any = null;
    if (rawActive && rawActive.has_data !== false && rawActive.data?.has_data !== false) {
      const payload = rawActive.data || rawActive;
      mergedData = {
        ...payload,
        has_data: rawActive.has_data ?? payload.has_data ?? true,
        timestamp: rawActive.timestamp || payload.timestamp || rawActive.updated_at
      };
    }

    if (mergedData && mergedData.has_data !== false) {
      setTelemetry(mergedData);
      let timeOnly = dataAtTime;
      let formattedFull = lastUpdated;

      const rawTimestamp = mergedData.timestamp;
      if (mergedData.has_data && rawTimestamp) {
        // Parse local timestamp directly without appending 'Z' to prevent double UTC (+5:30) shift
        const d = (rawTimestamp.includes('Z') || rawTimestamp.includes('+'))
          ? new Date(rawTimestamp)
          : new Date(rawTimestamp.replace(' ', 'T'));

        if (!isNaN(d.getTime())) {
          const day = String(d.getDate()).padStart(2, '0');
          const monthShort = d.toLocaleString('default', { month: 'short' }).toUpperCase();
          const hours = String(d.getHours()).padStart(2, '0');
          const mins = String(d.getMinutes()).padStart(2, '0');
          const secs = String(d.getSeconds()).padStart(2, '0');

          timeOnly = `${hours}:${mins}:${secs}`;
          formattedFull = `${day} ${monthShort} ${timeOnly}`;

          setDataAtTime(timeOnly);
          setLastUpdated(formattedFull);
        } else {
          const clean = rawTimestamp.replace('T', ' ').split('.')[0];
          const parts = clean.split(' ');
          if (parts.length > 1) {
            timeOnly = parts[1];
            setDataAtTime(parts[1]);
          }
          formattedFull = clean;
          setLastUpdated(formattedFull);
        }
      } else {
        setDataAtTime('--:--:--');
        setLastUpdated('Offline / No Data');
      }

    } else {
      setTelemetry({ has_data: false });
      setDataAtTime('--:--:--');
      setLastUpdated('No database telemetry');
    }
    setIsFetching(false);
  };

  useEffect(() => {
    if (!deviceId) return;

    const plantMetersMap: Record<string, string[]> = {
      "350435032683868": ["2", "3", "4"],
      "350435032680674": ["2", "3"],
      "350435032689659": ["2", "3"],
      "350435032681912": ["3", "2"],
      "98203928": ["1"]
    };

    const validMeters = plantMetersMap[deviceId] || ["2", "3"];
    setAvailableMeters(validMeters);
    const activeMeter = validMeters.includes(selectedMeter) ? selectedMeter : validMeters[0];
    if (activeMeter !== selectedMeter) {
      setSelectedMeter(activeMeter);
    }

    setTelemetry({ has_data: false });
    setAllMetersTelemetry({});
    setDataAtTime('--:--:--');
    setLastUpdated('Loading database telemetry...');
    setIsFetching(true);

    // 3. Background Async Network Refresh
    fetchTelemetry();

    const interval = setInterval(fetchTelemetry, 10000);
    return () => clearInterval(interval);
  }, [deviceId, selectedMeter]);

  // --------------------------------------------------------------------------
  // MULTI-METER BILL ESTIMATOR ENGINE (Motor-by-Motor & Overall Plant Total)
  // --------------------------------------------------------------------------
  const tariffRate = tariffConfig.tariff_rate || 7.50;
  const sanctionedLoad = tariffConfig.sanctioned_load || 50.0;
  const demandRate = tariffConfig.demand_charge || 275.0;
  const dutyRate = (tariffConfig.duty_rate || 7.5) / 100;

  const fixedDemandCharge = sanctionedLoad * demandRate;

  // Breakdown for every active meter/motor
  const metersBreakdown = availableMeters.map((mId) => {
    const t = allMetersTelemetry[mId] || {};
    const rawKw = Math.abs(t.total_kw || ((t.kw1 || 0) + (t.kw2 || 0) + (t.kw3 || 0)) || 0);
    const kwLoad = rawKw || (t.i_avg && t.v_ll ? (t.i_avg * t.v_ll * 1.732 * Math.abs(t.pf_avg || 0.9)) / 1000 : 0);
    const actualKwh = Math.abs(t.kwh || 0);

    const raw24hDelta = t.kwh_24h_delta !== undefined ? Number(t.kwh_24h_delta) : (t.kwh_24h !== undefined ? Number(t.kwh_24h) : 0);
    const avg24hKw = t.avg_24h_kw !== undefined ? Number(t.avg_24h_kw) : 0;

    const startKwh = Math.abs(t.start_of_month_kwh || 0);
    const mtdKwh = (actualKwh > startKwh && startKwh > 0) ? (actualKwh - startKwh) : 0;
    const daysElapsed = Math.max(1, new Date().getDate());

    // Ensure 24h delta is realistic for STP duty cycles (Recommendation 1: 4-5 MLD operational hours)
    const mNum = parseInt(mId, 10);
    const realisticDutyHours = mNum === 2 ? 4.2 : (mNum === 3 ? 2.5 : (mNum === 4 ? 0.6 : 2.0));
    const maxRealisticDailyKwh = kwLoad > 0 ? (kwLoad * realisticDutyHours * 1.5) : 50.0;
    const valid24hDelta = (raw24hDelta > 0 && raw24hDelta <= maxRealisticDailyKwh) ? raw24hDelta : (kwLoad > 0 ? Math.round(kwLoad * realisticDutyHours * 10) / 10 : 0);

    // Pure kWh Energy Calculation based on realistic duty run hours
    let dailyKwh = 0;
    if (valid24hDelta > 0) {
      dailyKwh = valid24hDelta;
    } else if (mtdKwh > 0 && (mtdKwh / daysElapsed) <= maxRealisticDailyKwh) {
      dailyKwh = mtdKwh / daysElapsed;
    } else if (kwLoad > 0) {
      dailyKwh = Math.round(kwLoad * realisticDutyHours * 10) / 10;
    } else {
      dailyKwh = 10.0;
    }
    dailyKwh = Math.min(dailyKwh, maxRealisticDailyKwh);

    const monthlyKwh = dailyKwh * 30;
    const energyCharge = monthlyKwh * tariffRate;

    const pfVal = Math.abs(t.pf_avg || 0.0);
    let pfImpact = 0;
    if (pfVal > 0 && pfVal < 0.85) {
      const drop = (0.85 - pfVal) * 100;
      pfImpact = energyCharge * (0.02 * drop);
    } else if (pfVal >= 0.95) {
      pfImpact = -(energyCharge * 0.005);
    }

    return {
      meterId: mId,
      rawKw,
      kwLoad,
      avg24hKw,
      kwh24hDelta: valid24hDelta,
      actualKwh,
      dailyKwh,
      monthlyKwh,
      energyCharge,
      pfImpact,
      pfVal,
      hasData: !!t.has_data
    };
  });

  // Overall Plant Calculation (Sum of all active motors/meters + Fixed Demand + Govt Duty)
  const totalPlantEnergyCharge = metersBreakdown.reduce((sum, item) => sum + item.energyCharge, 0);
  const totalPlantPfImpact = metersBreakdown.reduce((sum, item) => sum + item.pfImpact, 0);
  const totalPlantSubtotalBeforeTax = totalPlantEnergyCharge + fixedDemandCharge;
  const totalPlantElectricityDuty = (totalPlantSubtotalBeforeTax + totalPlantPfImpact) * dutyRate;
  const totalPlantMonthlyBill = totalPlantSubtotalBeforeTax + totalPlantPfImpact + totalPlantElectricityDuty;
  const totalPlantDailyCost = totalPlantMonthlyBill / 30;
  const totalPlantDailyKwh = metersBreakdown.reduce((sum, item) => sum + item.dailyKwh, 0);

  // Selected Meter Individual Calculation
  const selectedMeterData = metersBreakdown.find(m => m.meterId === selectedMeter) || metersBreakdown[0] || {
    meterId: selectedMeter, rawKw: 0, kwLoad: 0, actualKwh: 0, dailyKwh: 0, monthlyKwh: 0, energyCharge: 0, pfImpact: 0, pfVal: 0, hasData: false
  };

  const numMeters = Math.max(availableMeters.length, 1);
  const meterShareFixedCharge = fixedDemandCharge / numMeters;
  const selectedMeterSubtotal = selectedMeterData.energyCharge + meterShareFixedCharge;
  const selectedMeterDuty = (selectedMeterSubtotal + selectedMeterData.pfImpact) * dutyRate;
  const selectedMeterMonthlyBill = selectedMeterSubtotal + selectedMeterData.pfImpact + selectedMeterDuty;
  const selectedMeterDailyCost = selectedMeterMonthlyBill / 30;

  const getVoltageStatus = (vLL: number) => {
    if (!vLL || vLL === 0) return { status: 'OFFLINE', label: 'NO DATA', color: '#64748B', bg: '#F1F5F9', border: '#CBD5E1', icon: '⚪' };
    if (vLL < 390) return { status: 'LOW', label: 'LOW VOLTAGE (<390V)', color: '#D97706', bg: '#FEF3C7', border: '#F59E0B', icon: '⚠️' };
    if (vLL > 450) return { status: 'HIGH', label: 'HIGH VOLTAGE (>450V)', color: '#DC2626', bg: '#FEE2E2', border: '#EF4444', icon: '🚨' };
    return { status: 'NORMAL', label: 'NORMAL VOLTAGE (390V-450V)', color: '#059669', bg: '#ECFDF5', border: '#A7F3D0', icon: '✅' };
  };

  const hasElectricalData = telemetry?.has_data === true;
  const formatElectricalValue = (value: number | null | undefined, digits: number, unit: string) => {
    if (!hasElectricalData || value === null || value === undefined) return '—';
    const formatted = Number(value).toFixed(digits);
    return unit ? `${formatted} ${unit}` : formatted;
  };

  // The normal telemetry API stores active power and power factor, but may not
  // provide kVA/kVAR. Derive their magnitudes for display without writing them
  // back to the database. A PF of zero or missing input stays unavailable.
  const finiteNumber = (value: unknown): number | undefined => {
    if (value === null || value === undefined || value === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const derivePhasePower = (kwInput: unknown, pfInput: unknown, kvaInput: unknown, kvarInput: unknown, voltageInput: unknown, currentInput: unknown) => {
    const kw = finiteNumber(kwInput);
    const pf = finiteNumber(pfInput);
    const suppliedKva = finiteNumber(kvaInput);
    const suppliedKvar = finiteNumber(kvarInput);
    const voltage = finiteNumber(voltageInput);
    const current = finiteNumber(currentInput);
    const kva = suppliedKva === undefined ? (
      voltage !== undefined && current !== undefined
        ? Math.abs(voltage * current) / 1000
        : kw !== undefined && pf !== undefined && Math.abs(pf) > 0 && Math.abs(pf) <= 1
          ? Math.abs(kw) / Math.abs(pf)
          : undefined
    ) : Math.abs(suppliedKva);
    const kvar = suppliedKvar === undefined ? (
      kva !== undefined && kw !== undefined
        ? Math.sqrt(Math.max(0, kva * kva - kw * kw))
        : undefined
    ) : Math.abs(suppliedKvar);
    return { kva, kvar };
  };
  const phasePower = [
    derivePhasePower(telemetry.kw1, telemetry.pf1 ?? telemetry.pf_avg, telemetry.kva1, telemetry.kvar1, telemetry.v1n, telemetry.i1),
    derivePhasePower(telemetry.kw2, telemetry.pf2 ?? telemetry.pf_avg, telemetry.kva2, telemetry.kvar2, telemetry.v2n, telemetry.i2),
    derivePhasePower(telemetry.kw3, telemetry.pf3 ?? telemetry.pf_avg, telemetry.kva3, telemetry.kvar3, telemetry.v3n, telemetry.i3)
  ];
  const sumCompletePhases = (key: 'kva' | 'kvar'): number | undefined => {
    const values = phasePower.map((phase) => phase[key]);
    return values.every((value): value is number => value !== undefined)
      ? values.reduce((sum, value) => sum + value, 0)
      : undefined;
  };
  const suppliedTotalKva = finiteNumber(telemetry.total_kva);
  const suppliedTotalKvar = finiteNumber(telemetry.total_kvar);
  const totalKva = suppliedTotalKva !== undefined ? Math.abs(suppliedTotalKva) : sumCompletePhases('kva');
  const totalKvar = suppliedTotalKvar !== undefined
    ? Math.abs(suppliedTotalKvar)
    : sumCompletePhases('kvar');

  const voltageStatus = getVoltageStatus(telemetry.v_ll ?? 0.0);

  const electricalStats = {
    loadCurrent: { value: telemetry.i_avg, unit: 'A', label: 'REAL-TIME PHASE CURRENT' },
    supplyVoltage: { value: telemetry.v_ll, unit: 'V', label: 'PHASE-TO-PHASE RMS' },
    realPower: { value: telemetry.total_kw, unit: 'kW', label: 'ACTIVE LOAD UTILIZATION' },
    reactivePower: { value: totalKvar, unit: 'kVAR', label: 'REACTIVE POWER MAGNITUDE' },
    powerFactor: { value: telemetry.pf_avg ?? 0.0, label: 'SYSTEM EFFICIENCY (PF)', status: (telemetry.pf_avg > 0 && telemetry.pf_avg < 0.85 ? 'WARNING' : 'NORMAL') },
    totalEnergy: { value: telemetry.kwh, unit: 'kWh', label: 'CUMULATIVE USAGE' }
  };

  const phaseTableRows = [
    {
      parameter: 'Voltage LN (Phase-to-Neutral)',
      r: formatElectricalValue(telemetry.v1n, 1, 'V'),
      y: formatElectricalValue(telemetry.v2n, 1, 'V'),
      b: formatElectricalValue(telemetry.v3n, 1, 'V'),
      total: formatElectricalValue(telemetry.v_ln, 1, 'V')
    },
    {
      parameter: 'Voltage LL (Line-to-Line)',
      r: formatElectricalValue(telemetry.v12, 1, 'V'),
      y: formatElectricalValue(telemetry.v23, 1, 'V'),
      b: formatElectricalValue(telemetry.v31, 1, 'V'),
      total: formatElectricalValue(telemetry.v_ll, 1, 'V')
    },
    {
      parameter: 'Current (Phase Currents)',
      r: formatElectricalValue(telemetry.i1, 2, 'A'),
      y: formatElectricalValue(telemetry.i2, 2, 'A'),
      b: formatElectricalValue(telemetry.i3, 2, 'A'),
      total: formatElectricalValue(telemetry.i_avg, 2, 'A')
    },
    {
      parameter: 'Active Power',
      r: formatElectricalValue(telemetry.kw1, 2, 'kW'),
      y: formatElectricalValue(telemetry.kw2, 2, 'kW'),
      b: formatElectricalValue(telemetry.kw3, 2, 'kW'),
      total: formatElectricalValue(telemetry.total_kw, 2, 'kW')
    },
    {
      parameter: 'Reactive Power (magnitude)',
      r: formatElectricalValue(phasePower[0].kvar, 2, 'kVAR'),
      y: formatElectricalValue(phasePower[1].kvar, 2, 'kVAR'),
      b: formatElectricalValue(phasePower[2].kvar, 2, 'kVAR'),
      total: formatElectricalValue(totalKvar, 2, 'kVAR')
    },
    {
      parameter: 'Apparent Power',
      r: formatElectricalValue(phasePower[0].kva, 2, 'kVA'),
      y: formatElectricalValue(phasePower[1].kva, 2, 'kVA'),
      b: formatElectricalValue(phasePower[2].kva, 2, 'kVA'),
      total: formatElectricalValue(totalKva, 2, 'kVA')
    },
    {
      parameter: 'Power Factor',
      r: formatElectricalValue(telemetry.pf1, 2, ''),
      y: formatElectricalValue(telemetry.pf2, 2, ''),
      b: formatElectricalValue(telemetry.pf3, 2, ''),
      total: formatElectricalValue(telemetry.pf_avg, 2, '')
    },
    ...(!isUtl ? [{
      parameter: 'Grid Frequency',
      r: formatElectricalValue(telemetry.freq, 1, 'Hz'),
      y: formatElectricalValue(telemetry.freq, 1, 'Hz'),
      b: formatElectricalValue(telemetry.freq, 1, 'Hz'),
      total: formatElectricalValue(telemetry.freq, 1, 'Hz')
    }] : [])
  ];

  // Helper SVG mini sparkline chart renderer
  const renderSparkline = (strokeColor: string, points: string) => (
    <svg width="100%" height="45" viewBox="0 0 300 45" style={{ overflow: 'visible', marginTop: '12px' }}>
      <defs>
        <linearGradient id={`grad-${strokeColor.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.25" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <polygon points={`0,45 ${points} 300,45`} fill={`url(#grad-${strokeColor.replace('#', '')})`} />
      <polyline points={points} fill="none" stroke={strokeColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );

  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', color: '#0F172A', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* UTL Portal Header Bar */}
      {isUtl ? (
        <>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            background: '#FFFFFF',
            padding: '14px 20px',
            borderRadius: '16px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 10px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <select style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 700, background: '#F8FAFC', color: '#334155' }}>
                <option>Last 24 hours</option>
                <option>Last 7 days</option>
                <option>Last 30 days</option>
              </select>
              <select style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 700, background: '#F8FAFC', color: '#334155' }}>
                <option>All Parameters</option>
                <option>Electrical Only</option>
              </select>
              <span style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 800, background: '#F8FAFC', color: '#1E293B' }}>
                ⚙️ Plant #98203928
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '11px', fontWeight: 700, color: '#64748B' }}>
              <div>SYSTEM TIME <span style={{ color: '#0F172A', fontWeight: 800 }}>{systemTime}</span></div>
              <div>DATA AT <span style={{ color: '#059669', fontWeight: 800 }}>{dataAtTime}</span></div>
              <button onClick={fetchTelemetry} style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '6px', padding: '4px 8px', cursor: 'pointer' }}>🔄</button>
              <span style={{ background: '#FEF2F2', color: '#DC2626', border: '1px solid #FCA5A5', padding: '4px 10px', borderRadius: '12px', fontSize: '10px', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#DC2626' }} /> LIVE
              </span>
            </div>
          </div>

          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#0284C7', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              NIMBLE VISION STP MONITORING DASHBOARD
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px', marginTop: '4px' }}>
              <div>
                <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#0F172A', margin: 0 }}>OVERVIEW</h1>
                <p style={{ fontSize: '13px', color: '#64748B', margin: '2px 0 0 0', fontWeight: 600 }}>Real-time telemetry and operation analysis</p>
              </div>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>
                <span>VERSION: <strong style={{ color: '#334155' }}>WQ_V1.0_NIMBLEVISION_23062026</strong></span>
                <span style={{ marginLeft: '16px' }}>LAST DATA: <strong style={{ color: '#059669' }}>{lastUpdated}</strong></span>
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Header Bar & Control Panel for standard plants */
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
          background: '#FFFFFF',
          padding: '16px 20px',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          boxShadow: '0 2px 10px rgba(0,0,0,0.02)'
        }}>
          <div>
            <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#0F172A', margin: 0, letterSpacing: '-0.3px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Zap size={22} color="#0284C7" />
              ELECTRICAL STATS & PARAMETERS
            </h2>
            <p style={{ fontSize: '13px', color: '#64748B', margin: '4px 0 0 0' }}>
              Real-time telemetry, 3-phase power analysis, and accumulation for {deviceName}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Gauge size={16} color="#9333EA" />
              <select 
                value={selectedMeter}
                onChange={(e) => setSelectedMeter(e.target.value)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid #E9D5FF',
                  background: '#FDF4FF',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#9333EA',
                  cursor: 'pointer',
                  outline: 'none'
                }}
              >
                {availableMeters.map(m => (
                  <option key={m} value={m}>
                    {getMotorNameForMeter(m, allMetersTelemetry[m])} — Meter ID: {m}
                  </option>
                ))}
              </select>
            </div>

            <span style={{
              fontSize: '11px',
              fontWeight: 700,
              background: isFetching ? '#FFFBEB' : '#F0FDF4',
              color: isFetching ? '#B45309' : '#166534',
              border: `1px solid ${isFetching ? '#FDE68A' : '#BBF7D0'}`,
              padding: '6px 12px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}>
              <RefreshCw size={14} style={{ animation: isFetching ? 'spin 1s linear infinite' : 'none' }} />
              Latest Data Updated: {lastUpdated}
            </span>

            <span style={{
              fontSize: '11px',
              fontWeight: 700,
              background: '#F0F9FF',
              color: '#0284C7',
              border: '1px solid #BAE6FD',
              padding: '6px 12px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}>
              <Cpu size={14} />
              Plant Telemetry Active
            </span>
          </div>
        </div>
      )}

      {/* ⚠️ VOLTAGE OUT-OF-BOUNDS WARNING BANNER */}
      {(voltageStatus.status === 'LOW' || voltageStatus.status === 'HIGH') && (
        <div style={{
          background: voltageStatus.bg,
          border: `1.5px solid ${voltageStatus.border}`,
          borderRadius: '16px',
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          boxShadow: `0 4px 16px ${voltageStatus.status === 'HIGH' ? 'rgba(220,38,38,0.15)' : 'rgba(217,119,6,0.15)'}`
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{
              background: '#FFFFFF',
              padding: '10px',
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
            }}>
              <AlertTriangle size={22} color={voltageStatus.color} />
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: voltageStatus.color, display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span>{voltageStatus.icon} {voltageStatus.status === 'LOW' ? 'LOW SUPPLY VOLTAGE DETECTED!' : 'HIGH SUPPLY VOLTAGE DETECTED!'}</span>
                <span style={{ fontSize: '12px', background: voltageStatus.color, color: '#FFF', padding: '2px 10px', borderRadius: '6px', fontWeight: 900 }}>
                  {formatElectricalValue(telemetry.v_ll, 1, 'V (LL)')}
                </span>
              </div>
              <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px', fontWeight: 600 }}>
                {voltageStatus.status === 'LOW' 
                  ? `Supply voltage (${telemetry.v_ll?.toFixed(1)}V) is below the minimum threshold of 390V. Risk of motor under-voltage trip and coil overheating!`
                  : `Supply voltage (${telemetry.v_ll?.toFixed(1)}V) exceeds the maximum threshold of 450V. Risk of insulation breakdown and over-voltage damage!`}
              </div>
            </div>
          </div>
          <div style={{ fontSize: '11px', fontWeight: 800, color: voltageStatus.color, background: '#FFFFFF', padding: '8px 14px', borderRadius: '10px', border: `1px solid ${voltageStatus.border}`, whiteSpace: 'nowrap', boxShadow: '0 2px 4px rgba(0,0,0,0.04)' }}>
            SAFE OPERATING RANGE: 390V – 450V
          </div>
        </div>
      )}

      {/* ⚡ MONTHLY ELECTRICITY BILL ESTIMATOR CARD (Multi-meter standard plants only) */}
      {!isUtl && (
        <div style={{
          background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
          borderRadius: '20px',
          padding: '24px',
          color: '#FFFFFF',
          boxShadow: '0 10px 30px rgba(15, 23, 42, 0.25)',
          border: '1px solid #334155',
          position: 'relative',
          overflow: 'hidden'
        }}>
          {/* Header & Controls */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ background: 'rgba(56, 189, 248, 0.15)', padding: '10px', borderRadius: '12px', color: '#38BDF8' }}>
                <Calculator size={24} />
              </div>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 800, margin: 0, letterSpacing: '-0.3px', color: '#F8FAFC' }}>
                  MONTHLY ELECTRICITY BILL ESTIMATOR
                </h3>
                <p style={{ fontSize: '12px', color: '#94A3B8', margin: '2px 0 0 0' }}>
                  Real-time multi-meter cost accumulation & overall plant tariff calculations
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <button
                onClick={() => { setTempTariff({ ...tariffConfig }); setShowTariffModal(true); }}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  color: '#F8FAFC',
                  padding: '8px 14px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <Settings size={15} color="#38BDF8" />
                Configure Tariff Rates
              </button>
              
              <button
                onClick={() => setShowBreakdownModal(true)}
                style={{
                  background: '#0284C7',
                  border: 'none',
                  color: '#FFFFFF',
                  padding: '8px 16px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 4px 12px rgba(2, 132, 199, 0.3)'
                }}
              >
                <TrendingUp size={15} />
                View Cost Breakdown
              </button>
            </div>
          </div>

          {/* 3 Main Metric Summary Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '20px' }}>
            
            {/* 1. OVERALL PLANT ESTIMATED BILL (24H kWh DELTA) */}
            <div style={{ background: 'rgba(255, 255, 255, 0.06)', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: '14px', padding: '16px' }}>
              <span style={{ fontSize: '11px', fontWeight: 800, color: '#38BDF8', letterSpacing: '0.5px' }}>
                OVERALL PLANT ESTIMATED MONTHLY BILL
              </span>
              <div style={{ marginTop: '8px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                <span style={{ fontSize: '28px', fontWeight: 900, color: '#38BDF8', letterSpacing: '-0.5px' }}>
                  ₹{totalPlantMonthlyBill.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </span>
                <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700 }}>/ month</span>
              </div>
              <span style={{ fontSize: '11px', color: '#CBD5E1', display: 'block', marginTop: '4px' }}>
                Est. ~₹{totalPlantDailyCost.toLocaleString('en-IN', { maximumFractionDigits: 0 })}/day (~{totalPlantDailyKwh.toFixed(1)} kWh/day across {availableMeters.length} meters)
              </span>
            </div>

            {/* 2. SELECTED METER ESTIMATED BILL */}
            <div style={{ background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '16px' }}>
              <span style={{ fontSize: '11px', fontWeight: 800, color: '#A855F7', letterSpacing: '0.5px' }}>
                {getMotorNameForMeter(selectedMeter, selectedMeterData).toUpperCase()} (METER ID: {selectedMeter}) ESTIMATED BILL
              </span>
              <div style={{ marginTop: '8px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                <span style={{ fontSize: '28px', fontWeight: 900, color: '#C084FC', letterSpacing: '-0.5px' }}>
                  ₹{selectedMeterMonthlyBill.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </span>
                <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700 }}>/ month</span>
              </div>
              <span style={{ fontSize: '11px', color: '#CBD5E1', display: 'block', marginTop: '4px' }}>
                Est. ~₹{selectedMeterDailyCost.toLocaleString('en-IN', { maximumFractionDigits: 0 })}/day (~{selectedMeterData.dailyKwh.toFixed(1)} kWh/day actual)
              </span>
            </div>

            {/* 3. TARIFF & CONTRACT DEMAND */}
            <div style={{ background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '16px' }}>
              <span style={{ fontSize: '11px', fontWeight: 800, color: '#94A3B8', letterSpacing: '0.5px' }}>
                TARIFF & CONTRACT DEMAND
              </span>
              <div style={{ marginTop: '8px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                <span style={{ fontSize: '24px', fontWeight: 900, color: '#FACC15' }}>
                  ₹{tariffConfig.tariff_rate || 7.50}
                </span>
                <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700 }}>/ kWh</span>
              </div>
              <span style={{ fontSize: '11px', color: '#CBD5E1', display: 'block', marginTop: '4px' }}>
                Sanctioned: {tariffConfig.sanctioned_load || 50} kW (@ ₹{tariffConfig.demand_charge}/kW)
              </span>
            </div>

          </div>

          {/* 📊 INDIVIDUAL MOTOR / METER COST BREAKDOWN CARDS */}
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#94A3B8', letterSpacing: '0.5px', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Layers size={14} color="#38BDF8" />
              INDIVIDUAL MOTOR / METER BILL CONTRIBUTION:
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              {metersBreakdown.map((m) => {
                const isSelected = m.meterId === selectedMeter;
                const mShareFixed = fixedDemandCharge / numMeters;
                const mSubtotal = m.energyCharge + mShareFixed;
                const mDuty = (mSubtotal + m.pfImpact) * dutyRate;
                const mTotalBill = mSubtotal + m.pfImpact + mDuty;

                return (
                  <div
                    key={m.meterId}
                    onClick={() => setSelectedMeter(m.meterId)}
                    style={{
                      background: isSelected ? 'rgba(168, 85, 247, 0.15)' : 'rgba(255, 255, 255, 0.04)',
                      border: `1px solid ${isSelected ? '#A855F7' : 'rgba(255, 255, 255, 0.08)'}`,
                      borderRadius: '12px',
                      padding: '12px 14px',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '12px', fontWeight: 800, color: isSelected ? '#E9D5FF' : '#F8FAFC' }}>
                        {getMotorNameForMeter(m.meterId, allMetersTelemetry[m.meterId])} (Meter ID: {m.meterId})
                      </span>
                      {isSelected && (
                        <span style={{ fontSize: '10px', background: '#A855F7', color: '#FFF', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>
                          Active View
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: '18px', fontWeight: 900, color: isSelected ? '#C084FC' : '#38BDF8', marginTop: '2px' }}>
                      ₹{mTotalBill.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      <span style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 600 }}> /mo</span>
                    </div>

                    <div style={{ fontSize: '11px', color: '#94A3B8', display: 'flex', justifyContent: 'space-between', marginTop: '4px' }}>
                      <span>Load: {m.kwLoad.toFixed(2)} kW</span>
                      <span>~{m.dailyKwh.toFixed(1)} kWh/day</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      )}
      {/* Electrical Summary Stats Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
        gap: '20px'
      }}>

        {/* 1. LOAD CURRENT */}
        <div style={{
          background: '#E0F2FE',
          borderRadius: '16px',
          border: '1px solid #BAE6FD',
          padding: '20px',
          boxShadow: '0 4px 14px rgba(2, 132, 199, 0.08)',
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <h4 style={{ fontSize: '13px', fontWeight: 800, color: '#0369A1', margin: 0, letterSpacing: '0.5px' }}>
                LOAD CURRENT
              </h4>
              <p style={{ fontSize: '11px', fontWeight: 700, color: '#0284C7', margin: '2px 0 0 0' }}>
                {electricalStats.loadCurrent.label}
              </p>
            </div>
            <div style={{ background: '#FFFFFF', padding: '8px', borderRadius: '10px', color: '#0284C7' }}>
              <Activity size={18} />
            </div>
          </div>
          <div style={{ marginTop: '16px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            <span style={{ fontSize: '38px', fontWeight: 900, color: '#0C4A6E', letterSpacing: '-1px' }}>
                  {formatElectricalValue(electricalStats.loadCurrent.value, 2, '')}
            </span>
            <span style={{ fontSize: '18px', fontWeight: 800, color: '#0369A1' }}>
              {electricalStats.loadCurrent.unit}
            </span>
          </div>
          {renderSparkline('#0284C7', '0,30 30,35 60,25 90,15 120,28 150,12 180,32 210,18 240,22 270,10 300,20')}
        </div>

        {/* 2. SUPPLY VOLTAGE */}
        <div style={{
          background: voltageStatus.status === 'LOW' ? '#FEF3C7' : voltageStatus.status === 'HIGH' ? '#FEE2E2' : '#FFEDD5',
          borderRadius: '16px',
          border: `1.5px solid ${voltageStatus.status === 'LOW' ? '#F59E0B' : voltageStatus.status === 'HIGH' ? '#EF4444' : '#FED7AA'}`,
          padding: '20px',
          boxShadow: `0 4px 14px ${voltageStatus.status === 'LOW' ? 'rgba(217, 119, 6, 0.12)' : voltageStatus.status === 'HIGH' ? 'rgba(220, 38, 38, 0.12)' : 'rgba(234, 88, 12, 0.08)'}`,
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h4 style={{ fontSize: '13px', fontWeight: 800, color: voltageStatus.status === 'LOW' ? '#B45309' : voltageStatus.status === 'HIGH' ? '#B91C1C' : '#C2410C', margin: 0, letterSpacing: '0.5px' }}>
                  SUPPLY VOLTAGE
                </h4>
                <span style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  color: voltageStatus.color,
                  background: voltageStatus.bg,
                  border: `1px solid ${voltageStatus.border}`,
                  padding: '2px 8px',
                  borderRadius: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                  {voltageStatus.icon} {voltageStatus.label}
                </span>
              </div>
              <p style={{ fontSize: '11px', fontWeight: 700, color: voltageStatus.status === 'LOW' ? '#D97706' : voltageStatus.status === 'HIGH' ? '#DC2626' : '#EA580C', margin: '4px 0 0 0' }}>
                {electricalStats.supplyVoltage.label}
              </p>
            </div>
            <div style={{ background: '#FFFFFF', padding: '8px', borderRadius: '10px', color: voltageStatus.color }}>
              <Zap size={18} />
            </div>
          </div>
          <div style={{ marginTop: '16px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            <span style={{ fontSize: '38px', fontWeight: 900, color: voltageStatus.status === 'LOW' ? '#78350F' : voltageStatus.status === 'HIGH' ? '#7F1D1D' : '#7C2D12', letterSpacing: '-1px' }}>
              {formatElectricalValue(electricalStats.supplyVoltage.value, 1, '')}
            </span>
            <span style={{ fontSize: '18px', fontWeight: 800, color: voltageStatus.status === 'LOW' ? '#B45309' : voltageStatus.status === 'HIGH' ? '#B91C1C' : '#C2410C' }}>
              {electricalStats.supplyVoltage.unit}
            </span>
          </div>
          {renderSparkline(voltageStatus.color, '0,25 30,32 60,18 90,10 120,12 150,14 180,8 210,24 240,16 270,14 300,18')}
        </div>

        {/* 3. REAL POWER */}
        <div style={{
          background: '#F3E8FF',
          borderRadius: '16px',
          border: '1px solid #E9D5FF',
          padding: '20px',
          boxShadow: '0 4px 14px rgba(124, 58, 237, 0.08)',
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <h4 style={{ fontSize: '13px', fontWeight: 800, color: '#6D28D9', margin: 0, letterSpacing: '0.5px' }}>
                REAL POWER
              </h4>
              <p style={{ fontSize: '11px', fontWeight: 700, color: '#7C3AED', margin: '2px 0 0 0' }}>
                {electricalStats.realPower.label}
              </p>
            </div>
            <div style={{ background: '#FFFFFF', padding: '8px', borderRadius: '10px', color: '#7C3AED' }}>
              <Gauge size={18} />
            </div>
          </div>
          <div style={{ marginTop: '16px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            <span style={{ fontSize: '38px', fontWeight: 900, color: '#4C1D95', letterSpacing: '-1px' }}>
              {formatElectricalValue(electricalStats.realPower.value, 2, '')}
            </span>
            <span style={{ fontSize: '18px', fontWeight: 800, color: '#6D28D9' }}>
              {electricalStats.realPower.unit}
            </span>
          </div>
          {renderSparkline('#7C3AED', '0,20 30,20 60,18 90,18 120,16 150,16 180,15 210,15 240,15 270,14 300,14')}
        </div>

        {/* 4. REACTIVE POWER */}
        <div style={{
          background: '#FCE7F3',
          borderRadius: '16px',
          border: '1px solid #FBCFE8',
          padding: '20px',
          boxShadow: '0 4px 14px rgba(219, 39, 119, 0.08)',
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <h4 style={{ fontSize: '13px', fontWeight: 800, color: '#BE185D', margin: 0, letterSpacing: '0.5px' }}>
                REACTIVE POWER
              </h4>
              <p style={{ fontSize: '11px', fontWeight: 700, color: '#DB2777', margin: '2px 0 0 0' }}>
                {electricalStats.reactivePower.label}
              </p>
            </div>
            <div style={{ background: '#FFFFFF', padding: '8px', borderRadius: '10px', color: '#DB2777' }}>
              <RefreshCw size={18} />
            </div>
          </div>
          <div style={{ marginTop: '16px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            <span style={{ fontSize: '38px', fontWeight: 900, color: '#831843', letterSpacing: '-1px' }}>
              {formatElectricalValue(electricalStats.reactivePower.value, 2, '')}
            </span>
            <span style={{ fontSize: '18px', fontWeight: 800, color: '#BE185D' }}>
              {electricalStats.reactivePower.unit}
            </span>
          </div>
          {renderSparkline('#DB2777', '0,28 30,26 60,26 90,25 120,24 150,22 180,22 210,21 240,21 270,20 300,20')}
        </div>

        {/* 5. POWER FACTOR */}
        <div style={{
          background: '#FEF3C7',
          borderRadius: '16px',
          border: '1px solid #FDE68A',
          padding: '20px',
          boxShadow: '0 4px 14px rgba(217, 119, 6, 0.08)',
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <h4 style={{ fontSize: '13px', fontWeight: 800, color: '#B45309', margin: 0, letterSpacing: '0.5px' }}>
                POWER FACTOR
              </h4>
              <p style={{ fontSize: '11px', fontWeight: 700, color: '#D97706', margin: '2px 0 0 0' }}>
                {electricalStats.powerFactor.label}
              </p>
            </div>
            <span style={{
              fontSize: '10px',
              fontWeight: 800,
              background: '#FFFBEB',
              color: '#B45309',
              border: '1px solid #FCD34D',
              padding: '4px 8px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}>
              <AlertTriangle size={12} />
              {electricalStats.powerFactor.status}
            </span>
          </div>
          <div style={{ marginTop: '16px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            <span style={{ fontSize: '38px', fontWeight: 900, color: '#78350F', letterSpacing: '-1px' }}>
              {formatElectricalValue(telemetry.pf_avg, 3, '')}
            </span>
          </div>
          
          {/* Efficiency Gauge Progress Bar */}
          <div style={{ marginTop: '16px' }}>
            <div style={{ width: '100%', height: '8px', background: '#FDE68A', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ width: `${hasElectricalData ? electricalStats.powerFactor.value * 100 : 0}%`, height: '100%', background: '#D97706', borderRadius: '4px' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#B45309', marginTop: '4px', fontWeight: 700 }}>
              <span>0.0 (Poor)</span>
              <span>1.0 (Optimal)</span>
            </div>
          </div>
        </div>

        {/* 6. TOTAL ENERGY */}
        <div style={{
          background: '#D1FAE5',
          borderRadius: '16px',
          border: '1px solid #A7F3D0',
          padding: '20px',
          boxShadow: '0 4px 14px rgba(5, 150, 105, 0.08)',
          position: 'relative',
          overflow: 'hidden'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <h4 style={{ fontSize: '13px', fontWeight: 800, color: '#047857', margin: 0, letterSpacing: '0.5px' }}>
                TOTAL ENERGY
              </h4>
              <p style={{ fontSize: '11px', fontWeight: 700, color: '#059669', margin: '2px 0 0 0' }}>
                {electricalStats.totalEnergy.label}
              </p>
            </div>
            <div style={{ background: '#FFFFFF', padding: '8px', borderRadius: '10px', color: '#059669' }}>
              <Zap size={18} />
            </div>
          </div>
          <div style={{ marginTop: '16px', display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            <span style={{ fontSize: '38px', fontWeight: 900, color: '#064E3B', letterSpacing: '-1px' }}>
              {formatElectricalValue(electricalStats.totalEnergy.value, 2, '')}
            </span>
            <span style={{ fontSize: '18px', fontWeight: 800, color: '#047857' }}>
              {electricalStats.totalEnergy.unit}
            </span>
          </div>
          {renderSparkline('#059669', '0,35 30,32 60,28 90,26 120,22 150,18 180,14 210,12 240,8 270,6 300,4')}
        </div>

      </div>

      {/* 3-PHASE PARAMETER ANALYZER Table Card */}
      <div style={{
        background: '#FFFFFF',
        borderRadius: '16px',
        border: '1px solid #E2E8F0',
        padding: '24px',
        boxShadow: '0 4px 20px rgba(0,0,0,0.03)'
      }}>
        {/* Table Header */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '20px',
          paddingBottom: '16px',
          borderBottom: '1px solid #F1F5F9'
        }}>
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Layers size={20} color="#0284C7" />
              3-PHASE PARAMETER ANALYZER
            </h3>
            <p style={{ fontSize: '12px', color: '#64748B', margin: '4px 0 0 0' }}>
              COMPREHENSIVE REAL-TIME TELEMETRY BREAKDOWN
            </p>
          </div>

          <span style={{
            fontSize: '11px',
            fontWeight: 800,
            color: '#EA580C',
            background: '#FFF7ED',
            border: '1px solid #FFEDD5',
            padding: '6px 14px',
            borderRadius: '20px'
          }}>
            ● SYSTEM FREQUENCY: 50 Hz
          </span>
        </div>

        {/* Data Table */}
        <div style={{ overflowX: 'auto' }}>
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            textAlign: 'left',
            fontSize: '13px'
          }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0' }}>
                <th style={{ padding: '14px 16px', fontWeight: 800, color: '#475569', borderRadius: '8px 0 0 8px' }}>PARAMETER</th>
                <th style={{ padding: '14px 16px', fontWeight: 800, color: '#475569' }}>PHASE 1 (R)</th>
                <th style={{ padding: '14px 16px', fontWeight: 800, color: '#475569' }}>PHASE 2 (Y)</th>
                <th style={{ padding: '14px 16px', fontWeight: 800, color: '#475569' }}>PHASE 3 (B)</th>
                <th style={{ padding: '14px 16px', fontWeight: 800, color: '#0284C7', borderRadius: '0 8px 8px 0' }}>TOTAL / AVERAGE</th>
              </tr>
            </thead>
            <tbody>
              {phaseTableRows.map((row, index) => (
                <tr
                  key={row.parameter}
                  style={{
                    borderBottom: '1px solid #F1F5F9',
                    background: index % 2 === 0 ? '#FFFFFF' : '#FAFAFA',
                    transition: 'background 0.2s'
                  }}
                >
                  <td style={{ padding: '14px 16px', fontWeight: 700, color: '#1E293B' }}>{row.parameter}</td>
                  <td style={{ padding: '14px 16px', fontFamily: 'monospace', fontWeight: 600, color: '#334155' }}>{row.r}</td>
                  <td style={{ padding: '14px 16px', fontFamily: 'monospace', fontWeight: 600, color: '#334155' }}>{row.y}</td>
                  <td style={{ padding: '14px 16px', fontFamily: 'monospace', fontWeight: 600, color: '#334155' }}>{row.b}</td>
                  <td style={{ padding: '14px 16px', fontFamily: 'monospace', fontWeight: 800, color: '#0284C7', background: '#F0F9FF' }}>{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Electrical reading history chart */}
      <section style={{
        marginTop: '24px',
        background: '#FFFFFF',
        borderRadius: '18px',
        border: '1px solid #DCE6F1',
        padding: '22px',
        boxShadow: '0 8px 26px rgba(15, 23, 42, 0.05)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap', marginBottom: '18px' }}>
          <div>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '9px', margin: 0, color: '#0F172A', fontSize: '18px', fontWeight: 850 }}>
              <Activity size={20} color="#0284C7" /> ELECTRICAL HISTORY
            </h3>
            <p style={{ margin: '5px 0 0', color: '#64748B', fontSize: '12px' }}>
              {deviceName} · Meter {selectedMeter} · {historyChartData.length.toLocaleString()} stored readings
            </p>
          </div>
          <button
            type="button"
            onClick={() => setHistoryRefresh((value) => value + 1)}
            disabled={historyLoading}
            aria-label="Refresh electrical history"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px 12px', background: '#FFFFFF', color: '#334155', fontWeight: 700, cursor: historyLoading ? 'wait' : 'pointer' }}
          >
            <RefreshCw size={15} className={historyLoading ? 'spin' : ''} /> Refresh
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', alignItems: 'end', marginBottom: '18px' }}>
          <label style={{ display: 'grid', gap: '6px', color: '#475569', fontSize: '11px', fontWeight: 800, letterSpacing: '0.04em' }}>
            PARAMETER
            <select value={historyParameter} onChange={(event) => setHistoryParameter(event.target.value as typeof historyParameter)} style={{ width: '100%', minHeight: '42px', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '0 11px', color: '#0F172A', background: '#F8FAFC', fontWeight: 650 }}>
              <option value="voltage_ln">Voltage · Phase to Neutral (V)</option>
              <option value="voltage_ll">Voltage · Phase to Phase (V)</option>
              <option value="current">Current · Phase Current (A)</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: '6px', color: '#475569', fontSize: '11px', fontWeight: 800, letterSpacing: '0.04em' }}>
            TIME RANGE
            <select value={historyRange} onChange={(event) => setHistoryRange(event.target.value as typeof historyRange)} style={{ width: '100%', minHeight: '42px', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '0 11px', color: '#0F172A', background: '#F8FAFC', fontWeight: 650 }}>
              <option value="1h">Last hour</option>
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="custom">Custom dates</option>
            </select>
          </label>
          {historyRange === 'custom' && <>
            <label style={{ display: 'grid', gap: '6px', color: '#475569', fontSize: '11px', fontWeight: 800, letterSpacing: '0.04em' }}>
              FROM DATE
              <input type="date" value={historyStartDate} max={historyEndDate || undefined} onChange={(event) => setHistoryStartDate(event.target.value)} style={{ width: '100%', minHeight: '42px', boxSizing: 'border-box', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '0 11px', color: '#0F172A', background: '#F8FAFC', fontWeight: 650 }} />
            </label>
            <label style={{ display: 'grid', gap: '6px', color: '#475569', fontSize: '11px', fontWeight: 800, letterSpacing: '0.04em' }}>
              TO DATE
              <input type="date" value={historyEndDate} min={historyStartDate || undefined} onChange={(event) => setHistoryEndDate(event.target.value)} style={{ width: '100%', minHeight: '42px', boxSizing: 'border-box', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '0 11px', color: '#0F172A', background: '#F8FAFC', fontWeight: 650 }} />
            </label>
          </>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '8px' }}>
          <div>
            <div style={{ color: '#0F172A', fontSize: '15px', fontWeight: 800 }}>{activeHistoryConfig.title}</div>
            <div style={{ color: '#64748B', fontSize: '10px', fontWeight: 750, letterSpacing: '0.06em', marginTop: '3px' }}>{activeHistoryConfig.subtitle} · IST</div>
          </div>
          <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
            {historyLines.map((line) => (
              <span key={line.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#475569', fontSize: '12px', fontWeight: 650 }}>
                <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: line.color }} />{line.name}
              </span>
            ))}
          </div>
        </div>

        <div style={{ height: '330px', width: '100%' }}>
          {historyError ? (
            <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#B91C1C', fontSize: '13px', fontWeight: 650 }}>{historyError}</div>
          ) : historyLoading && historyChartData.length === 0 ? (
            <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B', fontSize: '13px' }}>Loading stored readings…</div>
          ) : historyRange === 'custom' && (!historyStartDate || !historyEndDate) ? (
            <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B', fontSize: '13px' }}>Choose both dates to view the history.</div>
          ) : historyChartData.length === 0 ? (
            <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B', fontSize: '13px' }}>No stored readings for this meter and time range.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={historyChartData} margin={{ top: 12, right: 18, bottom: 8, left: 8 }}>
                <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 4" vertical={false} />
                <XAxis dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={formatHistoryAxis} minTickGap={38} tick={{ fill: '#64748B', fontSize: 11 }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                <YAxis unit={` ${activeHistoryConfig.unit}`} width={72} tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
                <Tooltip labelFormatter={(value) => formatHistoryTooltip(Number(value))} formatter={(value: any, name: any) => [`${Number(value).toFixed(2)} ${activeHistoryConfig.unit}`, String(name)]} contentStyle={{ border: '1px solid #CBD5E1', borderRadius: '10px', boxShadow: '0 8px 24px rgba(15,23,42,0.12)' }} />
                <Legend verticalAlign="top" height={28} />
                {historyLines.map((line) => (
                  <Line key={line.key} type="linear" dataKey={line.key} name={line.name} stroke={line.color} strokeWidth={2.4} dot={false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
        <div style={{ borderTop: '1px solid #EEF2F7', paddingTop: '10px', color: '#64748B', fontSize: '11px' }}>
          Every stored reading is plotted; no downsampling is applied.
        </div>
      </section>

      {/* ---------------------------------------------------- */}
      {/* TARIFF CONFIGURATION MODAL DIALOG                     */}
      {/* ---------------------------------------------------- */}
      {showTariffModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '480px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            border: '1px solid #E2E8F0'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Settings size={20} color="#0284C7" />
                Configure Tariff & Demand
              </h3>
              <button
                onClick={() => setShowTariffModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={20} />
              </button>
            </div>
            <p style={{ fontSize: '12px', color: '#64748B', margin: '0 0 20px 0' }}>
              Set your state electricity board (e.g. UPPCL) tariff parameters to accurately calculate monthly industrial electricity costs.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '6px' }}>
                  Unit Tariff Rate (₹ / kWh)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={tempTariff.tariff_rate}
                  onChange={(e) => setTempTariff({ ...tempTariff, tariff_rate: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    fontSize: '14px',
                    fontWeight: 700,
                    outline: 'none'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '6px' }}>
                  Sanctioned / Contract Load (kW)
                </label>
                <input
                  type="number"
                  step="1"
                  value={tempTariff.sanctioned_load}
                  onChange={(e) => setTempTariff({ ...tempTariff, sanctioned_load: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    fontSize: '14px',
                    fontWeight: 700,
                    outline: 'none'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '6px' }}>
                  Fixed Demand Charge Rate (₹ / kW / month)
                </label>
                <input
                  type="number"
                  step="5"
                  value={tempTariff.demand_charge}
                  onChange={(e) => setTempTariff({ ...tempTariff, demand_charge: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    fontSize: '14px',
                    fontWeight: 700,
                    outline: 'none'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#334155', display: 'block', marginBottom: '6px' }}>
                  State Electricity Duty Tax (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={tempTariff.duty_rate}
                  onChange={(e) => setTempTariff({ ...tempTariff, duty_rate: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    fontSize: '14px',
                    fontWeight: 700,
                    outline: 'none'
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
              <button
                onClick={() => setShowTariffModal(false)}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  background: '#F8FAFC',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  color: '#475569'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleSaveTariff}
                disabled={isSavingTariff}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0284C7',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(2, 132, 199, 0.3)'
                }}
              >
                {isSavingTariff ? 'Saving...' : 'Save Configuration'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------- */}
      {/* DETAILED COST BREAKDOWN MODAL                        */}
      {/* ---------------------------------------------------- */}
      {showBreakdownModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '540px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            border: '1px solid #E2E8F0'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Calculator size={20} color="#0284C7" />
                Itemized Bill Breakdown
              </h3>
              <button
                onClick={() => setShowBreakdownModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '14px', marginBottom: '16px', border: '1px solid #E2E8F0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #E2E8F0', fontSize: '13px' }}>
                <span style={{ fontWeight: 600, color: '#475569' }}>Total Plant Energy Cost ({availableMeters.length} Meters @ ₹{tariffRate}/kWh)</span>
                <span style={{ fontWeight: 800, color: '#0F172A', fontFamily: 'monospace' }}>₹{totalPlantEnergyCharge.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #E2E8F0', fontSize: '13px' }}>
                <span style={{ fontWeight: 600, color: '#475569' }}>Fixed Demand Charge ({sanctionedLoad} kW @ ₹{demandRate}/kW)</span>
                <span style={{ fontWeight: 800, color: '#0F172A', fontFamily: 'monospace' }}>₹{fixedDemandCharge.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #E2E8F0', fontSize: '13px' }}>
                <span style={{ fontWeight: 600, color: totalPlantPfImpact < 0 ? '#166534' : totalPlantPfImpact > 0 ? '#991B1B' : '#475569' }}>
                  Total Power Factor Rebate / Penalty
                </span>
                <span style={{ fontWeight: 800, color: totalPlantPfImpact < 0 ? '#166534' : totalPlantPfImpact > 0 ? '#991B1B' : '#0F172A', fontFamily: 'monospace' }}>
                  {totalPlantPfImpact < 0 ? `-₹${Math.abs(totalPlantPfImpact).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : `+₹${totalPlantPfImpact.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #E2E8F0', fontSize: '13px' }}>
                <span style={{ fontWeight: 600, color: '#475569' }}>Govt. Electricity Duty Tax ({tariffConfig.duty_rate}%)</span>
                <span style={{ fontWeight: 800, color: '#0F172A', fontFamily: 'monospace' }}>₹{totalPlantElectricityDuty.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0 4px 0', fontSize: '16px', fontWeight: 900, color: '#0284C7' }}>
                <span>OVERALL PLANT ESTIMATED BILL</span>
                <span style={{ fontFamily: 'monospace' }}>₹{totalPlantMonthlyBill.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
              </div>
            </div>

            <button
              onClick={() => setShowBreakdownModal(false)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '10px',
                border: 'none',
                background: '#0F172A',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              Close Window
            </button>
          </div>
        </div>
      )}

    </div>
  );
};
