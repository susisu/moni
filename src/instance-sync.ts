export type Instantiated<F, I> = {
  readonly factory: F;
  readonly instance: I;
};

export type InstanceSync<F, I> = {
  /**
   * Syncs the instance with `factory`, and returns the instance to use in the current frame. The
   * instance is that of `factory` once it is created, and that of the previous factory until then.
   * If `factory` is `undefined`, the instance is destroyed immediately.
   */
  readonly sync: (factory: F | undefined) => Instantiated<F, I> | undefined;
};

export function createInstanceSync<F, I extends { readonly destroy: () => void }>(
  create: (factory: F) => Promise<I>,
): InstanceSync<F, I> {
  let current: Instantiated<F, I> | undefined = undefined;
  // The factory whose instance is being created.
  let pending: F | undefined = undefined;

  const startCreating = (factory: F): void => {
    pending = factory;
    create(factory).then(
      (instance) => {
        if (pending !== factory) {
          instance.destroy();
          return;
        }
        current?.instance.destroy();
        current = { factory, instance };
        pending = undefined;
      },
      (error: unknown) => {
        // Leaves `pending` as it is so that the creation is not retried on every frame.
        // oxlint-disable-next-line no-console
        console.error("Failed to create an instance", error);
      },
    );
  };

  return {
    sync: (factory) => {
      if (factory === undefined) {
        pending = undefined;
        current?.instance.destroy();
        current = undefined;
      } else if (factory === current?.factory) {
        pending = undefined;
      } else if (factory !== pending) {
        startCreating(factory);
      }
      return current;
    },
  };
}
