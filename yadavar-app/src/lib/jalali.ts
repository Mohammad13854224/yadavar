/** The Persian (Jalali) calendar: conversion to and from dates, for the month grid of «روز مرگ». */

const div = (a: number, b: number) => Math.trunc(a / b)
const mod = (a: number, b: number) => a - Math.floor(a / b) * b
const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178]

function g2d(gy: number, gm: number, gd: number) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752
  return d
}
function d2g(jdn: number) {
  let j = 4 * jdn + 139361631
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908
  const i = div(mod(j, 1461), 4) * 5 + 308
  const gd = div(mod(i, 153), 5) + 1
  const gm = mod(div(i, 153), 12) + 1
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6)
  return { gy, gm, gd }
}
function jalCal(jy: number) {
  let leapJ = -14
  let jp = BREAKS[0]
  let jump = 0
  for (let i = 1; i < BREAKS.length; i++) {
    const jm = BREAKS[i]
    jump = jm - jp
    if (jy < jm) break
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4)
    jp = jm
  }
  let n = jy - jp
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4)
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1
  const gy = jy + 621
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150
  const march = 20 + leapJ - leapG
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33
  let leap = mod(mod(n + 1, 33) - 1, 4)
  if (leap === -1) leap = 4
  return { gy, march, leap }
}
function j2d(jy: number, jm: number, jd: number) {
  const { gy, march } = jalCal(jy)
  return g2d(gy, 3, march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1
}
function d2j(jdn: number) {
  const gy = d2g(jdn).gy
  let jy = gy - 621
  const r = jalCal(jy)
  let k = jdn - g2d(gy, 3, r.march)
  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 }
    k -= 186
  } else {
    jy -= 1
    k += 179
    if (r.leap === 1) k += 1
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 }
}

export type JDate = { jy: number; jm: number; jd: number }

export const J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']
/** شنبه … جمعه */
export const J_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']

export function toJalali(t = Date.now()): JDate {
  const d = new Date(t)
  return d2j(g2d(d.getFullYear(), d.getMonth() + 1, d.getDate()))
}
/** the end of that day (local time), or its start */
export function jalaliToTs(jy: number, jm: number, jd: number, end = true): number {
  const g = d2g(j2d(jy, jm, jd))
  return end ? new Date(g.gy, g.gm - 1, g.gd, 23, 59, 59, 999).getTime() : new Date(g.gy, g.gm - 1, g.gd).getTime()
}
export function monthLength(jy: number, jm: number): number {
  return (jm === 12 ? j2d(jy + 1, 1, 1) : j2d(jy, jm + 1, 1)) - j2d(jy, jm, 1)
}
/** 0 = Saturday … 6 = Friday */
export const jalaliWeekday = (t: number) => (new Date(t).getDay() + 1) % 7
export function shiftMonth(jy: number, jm: number, delta: number) {
  let m = jm + delta
  let y = jy
  while (m < 1) (m += 12), y--
  while (m > 12) (m -= 12), y++
  return { jy: y, jm: m }
}
