import { describe, it, expect } from 'vitest';


import { containerClient } from '../../src/functions/httpTrigger'
import { subscribeToNotifications } from '../../src/functions/emailNotificationUtils'

describe("Unit Tests for Core Email Functions", () => {

  const context = console
  const api_url = process.env['api_url']


  it("400: Invalid key + Malformed email + Valid key with no record attached to it", async () => {
    // containerClient, deviceKey, email, tags, context
    let testCases = [
      [400, ['0OIL',                   'invalid email', []]],     // Invalid email
      [400, ['0OIL',                   'foo@bar.com', []]],      // Non-base58 chars
      [400, ['1',                      'foo@bar.com', []]],     // Invalid key length 
      [404, ['1234567891123456789112', 'foo@bar.com', []]],    // 404: No record for this key
    ]

    let response, testCase, testResult
    for(let [testResult, testCase] of testCases) { 
      console.log(testResult, testCase)
      response = await subscribeToNotifications(containerClient, ...testCase, console)
      expect(response.status).toBe(testResult)
    }
  })
})