import { availability } from '../lib/availability.mjs';
// The platform passes an execution context as its second argument.
// Keep it separate from availability()'s injectable test transport.
export default { fetch(request) { return availability(request); } };
