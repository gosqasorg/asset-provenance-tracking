#!/usr/bin/env node

import rawData from './data.mjs'
let context = console

const day = 1000 * 60 * 60 * 24 
const week = day * 7
const month = day * 30
const quarter = month * 3
const year = day * 365

context.log('Read ')
context.log(rawData.length)
context.log(' data values')
context.log(Math.min(...rawData))
context.log(Math.max(...rawData))
let theMin = Math.min(...rawData)
let theMax = Math.max(...rawData)
context.log(theMin)
context.log(theMax)


let data = cleanValues(rawData)

context.log('Retained ')
context.log(data.length)
context.log(' data values')
context.log(Math.min(...data))
context.log(Math.max(...data))
theMin = Math.min(...data)
theMax = Math.max(...data)
context.log(theMin)
context.log(theMax)

await writeFile('time_min.js', JSON.stringify(theMin), 'utf8')
await writeFile('time_max.js', JSON.stringify(theMax), 'utf8')


// No need to sort
function binByInterval(data, interval) {
    const min = Math.min(...data)
    const max = Math.max(...data)

    const n_bins = Math.ceil((max - min) / interval)
    context.log(min, max, n_bins)
    const bins = Array(n_bins).fill(0)

    let bin
    let datum
    for(datum of data) {
        bin = Math.floor((max - datum) / interval)
        bins[bin]++
    }

    return bins
}


// Prep
function cleanValues(data) {
    let clean = []
    for(let i = 0; i < data.length; i++) {

        // If invalid, continue
        if(data[i] < day) {
            console.log(`Encountered invalid value: ${data[i]}`)
            continue
        }

        // If the gauntlet is passed, add
        clean.push(data[i])
    }

    return clean;
}


import { writeFile } from 'node:fs/promises'

function writeBinsByInterval(data, interval, interval_name) {
    const by_interval = binByInterval(data, interval)
    let output = `export default [${by_interval}]`
    writeFile(`binned_by_${interval_name}.js`, output, 'utf8')
}




const by_day = writeBinsByInterval(data, day, 'day')
const by_week = writeBinsByInterval(data, week, 'week')
const by_month = writeBinsByInterval(data, month, 'month')
const by_quarter = writeBinsByInterval(data, quarter, 'quarter')
const by_year = writeBinsByInterval(data, year, 'year')

