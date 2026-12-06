import { whToKwh } from "./energy-accounting";

export const historyInterval = 15 * 60 * 1000;
export const historyWindow = 48 * 60 * 60 * 1000;
export interface HistorySample {
  time: number;
  powerW: number | null;
  energyWh: string | null;
  interval: number;
}
interface HistoryBucket {
  start: number;
  powerSum: number;
  powerCount: number;
  energyWh: string;
  energyCount: number;
  invalidPower: boolean;
  invalidEnergy: boolean;
  partial: boolean;
}
export interface HistoryState {
  version: 1;
  since: string | null;
  previous: HistorySample | null;
  buckets: HistoryBucket[];
}
export const emptyHistory = (): HistoryState => ({ version: 1, since: null, previous: null, buckets: [] });

export function appendHistory(previous: HistoryState, sample: HistorySample): HistoryState {
  if (previous.previous && sample.time <= previous.previous.time) return previous;
  const start = Math.floor(sample.time / historyInterval) * historyInterval;
  const old = previous.buckets.find(bucket => bucket.start === start);
  const bucket: HistoryBucket = old ? { ...old } : {
    start, powerSum: 0, powerCount: 0, energyWh: "0", energyCount: 0,
    invalidPower: false, invalidEnergy: false, partial: false,
  };
  const prior = previous.previous;
  let rejectedEnergy = false;
  const continuous = !!prior && sample.time - prior.time <= Math.min(historyInterval, Math.max(30000, sample.interval * 3000));
  const firstOrGap = !prior || !continuous;
  if (firstOrGap) bucket.partial = true;
  if (prior && !continuous && Math.floor(prior.time / historyInterval) === start)
    bucket.invalidPower = true;
  if (sample.powerW !== null && Number.isFinite(sample.powerW)) {
    bucket.powerSum += sample.powerW;
    bucket.powerCount++;
  } else { bucket.invalidPower = true; bucket.partial = true; }
  if (sample.energyWh === null) {
    bucket.invalidEnergy = true;
    bucket.partial = true;
  } else if (continuous && prior?.energyWh !== null && prior?.energyWh !== undefined) {
    const delta = BigInt(sample.energyWh) - BigInt(prior.energyWh);
    if (delta >= 0n) {
      bucket.energyWh = (BigInt(bucket.energyWh) + delta).toString();
      bucket.energyCount++;
    } else { bucket.invalidEnergy = true; bucket.partial = true; rejectedEnergy = true; }
  } else {
    // A reconnect does not turn accumulated outage consumption into a spike.
    bucket.partial = true;
    if (prior) bucket.invalidEnergy = true;
  }
  const cutoff = Math.floor((sample.time - historyWindow) / historyInterval) * historyInterval;
  const buckets = previous.buckets.filter(value => value.start !== start && value.start >= cutoff);
  buckets.push(bucket);
  buckets.sort((a, b) => a.start - b.start);
  return {
    version: 1,
    since: previous.since || (sample.powerW !== null || sample.energyWh !== null ? new Date(sample.time).toISOString() : null),
    previous: { ...sample, energyWh: rejectedEnergy ? null : sample.energyWh },
    buckets,
  };
}

export function historyPoints(state: HistoryState, now: number) {
  const from = now - historyWindow;
  const buckets = new Map(state.buckets.map(bucket => [bucket.start, bucket]));
  const points: { time: string; powerW: number | null; energyKwh: number | null; partial: boolean }[] = [];
  for (let start = Math.floor(from / historyInterval) * historyInterval; start <= now; start += historyInterval) {
    const bucket = buckets.get(start);
    // Never silently include pre-window energy from the clipped first interval.
    const outside = start < from;
    const energy = bucket ? whToKwh(BigInt(bucket.energyWh)) : null;
    points.push({
      time: new Date(Math.max(start, from)).toISOString(),
      // A failed sample must not erase all valid samples in this quarter hour.
      // The persisted aggregates also allow recovering previously hidden data.
      powerW: !outside && bucket && bucket.powerCount ? bucket.powerSum / bucket.powerCount : null,
      energyKwh: !outside && bucket && bucket.energyCount && typeof energy === "number" ? energy : null,
      partial: outside || !bucket || bucket.partial || bucket.invalidPower || bucket.invalidEnergy || start + historyInterval > now,
    });
  }
  return points;
}
