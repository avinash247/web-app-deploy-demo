import { create, fromBinary, toBinary, type DescMessage, type MessageInitShape, type MessageShape } from "@bufbuild/protobuf";

export function decodeGrpcWebRequest<T extends DescMessage>(
  schema: T,
  buffer: ArrayBuffer | Uint8Array
): MessageShape<T> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 5) {
    return create(schema);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(1, false);
  const payload = bytes.subarray(5, 5 + length);
  return fromBinary(schema, payload);
}

export function encodeGrpcWebResponse<T extends DescMessage>(
  schema: T,
  message: MessageInitShape<T>
): ArrayBuffer {
  const payload = toBinary(schema, create(schema, message));
  const trailers = new TextEncoder().encode("grpc-status: 0\r\ngrpc-message: \r\n");

  const frame = new Uint8Array(5 + payload.length + 5 + trailers.length);
  const view = new DataView(frame.buffer);

  // Data frame (flags = 0x00)
  frame[0] = 0x00;
  view.setUint32(1, payload.length, false);
  frame.set(payload, 5);

  // Trailer frame (flags = 0x80)
  const trailerOffset = 5 + payload.length;
  frame[trailerOffset] = 0x80;
  view.setUint32(trailerOffset + 1, trailers.length, false);
  frame.set(trailers, trailerOffset + 5);

  return frame.buffer;
}

export function encodeGrpcWebError(grpcStatus: number, message: string): ArrayBuffer {
  const trailers = new TextEncoder().encode(
    `grpc-status: ${grpcStatus}\r\ngrpc-message: ${encodeURIComponent(message)}\r\n`
  );
  const frame = new Uint8Array(5 + trailers.length);
  const view = new DataView(frame.buffer);
  frame[0] = 0x80;
  view.setUint32(1, trailers.length, false);
  frame.set(trailers, 5);
  return frame.buffer;
}
