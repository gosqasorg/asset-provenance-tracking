|                    |                                              |
| ------------------ | -------------------------------------------- |
| **Service**        | GDT: Quality Assurance Tracking (hosted Application and API) |
| **Provider**       | [Provider legal name] ("we", "us")           |
| **Hosting**        | Microsoft Azure, East US 2 region            |
| **Version**        | DRAFT - 1.0                                  |
| **Effective date** | 2027-01-01                                   |

---

## 1. Scope

This SLA covers only the **hosted GDT Application and API** that GOSQAS operates at [https://gosqas.org/gdt](https://gosqas.org/gdt).

It does **not** cover:
- Self-hosted or modified copies of the GDT open-source software. That software is provided under its open-source license [GNU Affero General Public License](https://github.com/gosqasorg/asset-provenance-tracking/blob/cba84b8b3a27509e7f75b7c4364ae4195b8b00c0/LICENSE), "as is" and without warranty.
- Client libraries, SDKs, or integrations that run outside GOSQAS' infrastructure.
- Beta, preview, or experimental endpoints marked as such in the documentation.

## 2. Service tiers

|                                 | **Free tier**                            | **Paid tier**                           |
| ------------------------------- | ---------------------------------------- | --------------------------------------- |
| Monthly uptime                  | 97.0% target (best effort)               | **99.5% commitment**                    |
| Allowed downtime (30-day month) | ~21.6 hours                              | ~3.6 hours                              |
| Service credits                 | None                                     | Yes (See Section 5)                         |
| Support channel                 | Community: GitHub Issues  | Email/ticket at [info@gosqas.org](mailto:info@gosqas.org) |
| Support response time           | No commitment                            | First response within **12 hours**      |

If you are interested in the paid tier SLA please contact us at [info@gosqas.org](mailto:info@gosqas.org).

## 3. How uptime is measured

- **Monthly Uptime %** = (total minutes in the month − Downtime minutes) ÷ total minutes in the month × 100.
- **Downtime** is any minute in which more than **5%** of valid requests to the Application's or API's production endpoints fail with an HTTP 5xx error or time out after **30** seconds, as measured by our monitoring from at least **2** external locations.
- Minutes excluded under Section 4 do not count as Downtime.
- We publish current status and incident history at `[https://status.example.com]`.

## 4. Exclusions
Downtime does not include unavailability caused by:

1. **Scheduled maintenance** announced at least 72 hours in advance on the status page, up to 4 hours per month.
2. **Emergency maintenance** to fix a critical security vulnerability or other activities to protect the confidentiality, integrity or future availability of the product.  Notification of the outage will be posted on the status page as promptly as possible.
3. **Customer causes:** requests that exceed documented rate limits, malformed requests, invalid credentials, or misuse that breaks the Terms of Service.
4. **Events outside our reasonable control**, including region-wide Microsoft Azure outages, internet backbone failures, and force majeure.
5. Suspension of your account for non-payment or for a Terms of Service violation.

## 5. Service credits (Paid tier only)

If Paid-tier Monthly Uptime falls below 99.5%, you are eligible for a credit against that month's Paid-tier fees:

| Monthly Uptime   | Credit |
| ---------------- | ------ |
| 99.0% to < 99.5% | 5%     |
| 95.0% to < 99.0% | 10%    |
| < 95.0%          | 50%    |

- **Claiming a credit:** email [info@gosqas.org](mailto:info@gosqas.org) within 30 days after the end of the affected month. Include your account ID and the dates and times of the impact.
- Credits are applied to a future invoice. They have no cash value and are not refunded.
- Total credits in a month will not exceed 50% of that month's Paid-tier fees.
- Service credits are your sole and exclusive remedy for any failure to meet this SLA on the paid tier of service.

## 6. Support

### Free tier
- Support comes through the community at [`Issues`](https://github.com/gosqasorg/asset-provenance-tracking/issues). Maintainers and other users respond as their time allows, and no response time is promised.
- Report security vulnerabilities privately as described in [`SECURITY.md`](https://github.com/gosqasorg/asset-provenance-tracking/blob/main/SECURITY.md).

### Paid tier
- Email or ticket at [info@gosqas.org](mailto:info@gosqas.org).
- **We send a first response within 12 hours** of receiving a request, [24 hours a day, 7 days a week].
- A "first response" means a person acknowledges the request and starts working on it. It does not mean the problem is resolved.

## 7. Customer responsibilities

- Use the Application and API as described in the documentation, within published rate limits.
- Keep your API credentials secure.
- Retry with exponential backoff when you receive transient 5xx errors.

## 8. Changes to this SLA

We may update this SLA. Material changes will be announced at least **30** days in advance on the status page and in the repository changelog. The version in effect at the start of a calendar month applies for that whole month.

## 9. Contact

- Status: `[https://status.example.com]`
- Paid support: [info@gosqas.org](mailto:info@gosqas.org)
- Community Support: https://github.com/gosqasorg/asset-provenance-tracking/issues