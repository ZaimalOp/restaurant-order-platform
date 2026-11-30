import { easypaisaProvider, jazzcashProvider } from './providers-pk';
import { registerPaymentProvider } from './providers';

export * from './client';
export * from './service';
export { mockProvider, paymentProvider, paymentProviders, registerPaymentProvider, signMock, type MerchantAccount, type PaymentDisplay, type PaymentProvider, type ProviderEvent } from './providers';
export { easypaisaHash, easypaisaProvider, jazzcashHash, jazzcashProvider, pkStamp } from './providers-pk';

registerPaymentProvider(jazzcashProvider);
registerPaymentProvider(easypaisaProvider);
