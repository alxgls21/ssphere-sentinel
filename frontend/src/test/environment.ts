export const testEnvironment = () =>
  ({
    email: {
      enabled: true,
      host: 'smtp.example.com',
      port: 587,
      security: 'starttls',
      fromAddress: 'sentinel@example.com',
      timeoutSeconds: 10,
      maxAgeHours: 24,
      consoleUrl: 'https://sentinel.example.com',
    },
    retention: {
      incidentDays: 365,
      notificationDays: 90,
      networkMeasurementDays: 30,
      snmpDays: 30,
      telemetryDays: 30,
      absentContainerDays: 14,
    },
    monitoring: {
      offlineThresholdSeconds: 180,
      thresholds: {
        resourceWarnPercent: 80,
        resourceCritPercent: 95,
        probeLossWarnPercent: 5,
        probeLatencyWarnMs: 150,
        targetCritFailures: 3,
      },
    },
  }) as const
