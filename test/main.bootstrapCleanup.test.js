import { assert, test } from "#tests/harness";
import { MockCanvas, setupDom } from "./helpers/mockDom.js";

function countListeners(target) {
  const listeners = target?.eventListeners;

  if (!listeners || typeof listeners !== "object") {
    return 0;
  }

  return Object.values(listeners).reduce(
    (total, bucket) => total + (Array.isArray(bucket) ? bucket.length : 0),
    0,
  );
}

test("createSimulation releases global listeners when bootstrap fails", async () => {
  const restore = setupDom();

  try {
    const { createSimulation } = await import("../src/main.js");

    assert.throws(
      () =>
        createSimulation({
          canvas: new MockCanvas(120, 120),
          requestAnimationFrame: () => {
            throw new Error("raf failure");
          },
          cancelAnimationFrame: () => {},
        }),
      /raf failure/,
      "the bootstrap failure should propagate to the caller",
    );

    // The bootstrap never hands back a controller, so nothing else could
    // release the engine's window/document observers or the UI manager's
    // keydown listener. They have to be torn down before the error escapes.
    assert.is(
      countListeners(window),
      0,
      "window observers should be released when bootstrap fails",
    );
    assert.is(
      countListeners(document),
      0,
      "document observers should be released when bootstrap fails",
    );
  } finally {
    restore();
  }
});

test("createSimulation releases global listeners when the UI bridge fails", async () => {
  const restore = setupDom();

  try {
    const { createSimulation } = await import("../src/main.js");
    const originalCreateElement = document.createElement.bind(document);

    document.createElement = (tagName) => {
      if (tagName === "div") {
        throw new Error("ui failure");
      }

      return originalCreateElement(tagName);
    };

    try {
      assert.throws(
        () =>
          createSimulation({
            canvas: new MockCanvas(120, 120),
            autoStart: false,
          }),
        /ui failure/,
        "the UI failure should propagate to the caller",
      );
    } finally {
      document.createElement = originalCreateElement;
    }

    assert.is(
      countListeners(window),
      0,
      "window observers should be released when the UI bridge fails",
    );
    assert.is(
      countListeners(document),
      0,
      "document observers should be released when the UI bridge fails",
    );
  } finally {
    restore();
  }
});

test("createSimulation destroy still releases listeners after a successful boot", async () => {
  const restore = setupDom();

  try {
    const { createSimulation } = await import("../src/main.js");
    const simulation = createSimulation({
      canvas: new MockCanvas(120, 120),
      autoStart: false,
    });

    assert.ok(
      countListeners(window) > 0,
      "a running simulation is expected to observe window events",
    );
    assert.ok(
      countListeners(document) > 0,
      "a running simulation is expected to observe document events",
    );

    simulation.destroy();

    assert.is(
      countListeners(window),
      0,
      "window observers should be released on destroy",
    );
    assert.is(
      countListeners(document),
      0,
      "document observers should be released on destroy",
    );
  } finally {
    restore();
  }
});
