import type { CartPort } from "../application/ports";

/** In-memory {@link CartPort}: records the add-to-cart requests a real Cart adapter would apply (reference only). */
export class InMemoryCartPort implements CartPort {
  readonly added: {
    readonly customerRef: string;
    readonly productRef: string;
    readonly variantRef?: string;
    readonly quantity: number;
  }[] = [];
  async addItem(input: {
    readonly customerRef: string;
    readonly productRef: string;
    readonly variantRef?: string;
    readonly quantity: number;
  }): Promise<{ readonly added: boolean }> {
    this.added.push(input);
    return { added: true };
  }
}
