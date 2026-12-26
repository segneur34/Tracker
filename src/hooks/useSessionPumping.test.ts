import { createElement, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImuRecording } from '../core/imuFile';
import type { PumpDetection } from '../core/pumping';
import type { CumulativeTrack, TrackPoint } from '../core/types';

const measured = vi.hoisted(() => vi.fn(() => []));
vi.mock('../core/pumping', async (original) => ({ ...(await original<object>()), measureFlightPumping: measured }));
const { useFlightPumping } = await import('./useSessionPumping');

const recording = {} as ImuRecording;
const detection = {} as PumpDetection;
const track: TrackPoint[] = [];
const cumulative = {} as CumulativeTrack;
const flight = (n: number, startMs: number, endMs: number) => ({ n, startMs, endMs, durationS: (endMs - startMs) / 1000 });

/** Rend la page une fois par liste de vols, les états gardés de l'une à l'autre ; durée du plus long vol, au dernier rendu. */
const renderEach = (lists: ReturnType<typeof flight>[][]): number => {
  const Page = () => {
    const [pass, setPass] = useState(0);
    const { podium } = useFlightPumping(recording, detection, track, cumulative, lists[pass]);
    if (pass < lists.length - 1) setPass(pass + 1);
    return String(podium[0]?.durationS);
  };
  return Number(renderToString(createElement(Page)));
};

describe('pumping des vols, refait seulement si un vol change (T2-1)', () => {
  beforeEach(() => measured.mockClear());

  it('deux listes de vols égales, un seul calcul', () => {
    renderEach([[flight(1, 0, 20_000)], [flight(1, 0, 20_000)], [flight(1, 0, 20_000)]]);
    expect(measured).toHaveBeenCalledTimes(1);
  });

  it('un vol qui commence, finit ou se numérote autrement : refait', () => {
    renderEach([[flight(1, 0, 20_000)], [flight(1, 1000, 20_000)], [flight(1, 1000, 21_000)], [flight(2, 1000, 21_000)]]);
    expect(measured).toHaveBeenCalledTimes(4);
  });

  it('le podium suit les vrais vols', () => {
    expect(renderEach([[flight(1, 0, 20_000)], [{ ...flight(1, 0, 20_000), durationS: 18 }]])).toBe(18);
  });
});
