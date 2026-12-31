// Unit tests: the payment page hosts a test build would be configured with (WS1). Placeholders only, never a
// provider's real domain: pay.example and pay.example.test (unit tests and the in-memory payment harness), gateway.example (Main's fake gateway in the database journeys).
process.env.EXPO_PUBLIC_PAYMENT_PAGE_HOSTS = process.env.EXPO_PUBLIC_PAYMENT_PAGE_HOSTS || "pay.example,pay.example.test,gateway.example";
