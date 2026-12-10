#!/usr/bin/env node

import { writeFile } from 'node:fs/promises'

let context = console

const day = 1
const week = day * 7
const month = day * 30
const quarter = month * 3
const year = day * 365


function binByInterval(data, interval) {
    const n_bins = Math.ceil( data.length / interval)
    const bins = Array(n_bins).fill(0)

    let bin
    let datum
    for(let n_day in data) {
        bin = Math.floor( n_day / interval)
        bins[bin] += data[n_day]
    }

    return bins
}

function writeBinsByInterval(data, interval, interval_name) {
    const by_interval = binByInterval(data, interval)
    let output = `export default [${by_interval}]`
    writeFile(`binned_by_${interval_name}.js`, output, 'utf8')
}



// --- Begin

import data from './blobs-daily-sept-14-2023-nov-30-2026.mjs'

context.log('Read ')
context.log(data.length)
context.log(' day-width bins')

const by_day = writeBinsByInterval(data, day, 'day')
const by_week = writeBinsByInterval(data, week, 'week')
const by_month = writeBinsByInterval(data, month, 'month')
const by_quarter = writeBinsByInterval(data, quarter, 'quarter')
const by_year = writeBinsByInterval(data, year, 'year')

