"use strict";
(() => {
  // ../../../../../../node_modules/.pnpm/@xylabs+platform@5.1.2/node_modules/@xylabs/platform/dist/browser/index-browser.mjs
  var subtle = globalThis.crypto.subtle;

  // ../../../../../../node_modules/.pnpm/@xylabs+threads@5.1.2_debug@4.4.3_observable-fns@0.6.1/node_modules/@xylabs/threads/dist/browser/worker/worker.browser.mjs
  var DefaultErrorSerializer = {
    deserialize(message) {
      return Object.assign(new Error(message.message), {
        name: message.name,
        stack: message.stack
      });
    },
    serialize(error) {
      return {
        __error_marker: "$$error",
        message: error.message,
        name: error.name,
        stack: error.stack
      };
    }
  };
  var isSerializedError = (thing) => thing && typeof thing === "object" && "__error_marker" in thing && thing.__error_marker === "$$error";
  var DefaultSerializer = {
    deserialize(message) {
      return isSerializedError(message) ? DefaultErrorSerializer.deserialize(message) : message;
    },
    serialize(input) {
      return input instanceof Error ? DefaultErrorSerializer.serialize(input) : input;
    }
  };
  globalThis.registeredSerializer = globalThis.registeredSerializer ?? DefaultSerializer;
  function deserialize(message) {
    return globalThis.registeredSerializer.deserialize(message);
  }
  function serialize(input) {
    return globalThis.registeredSerializer.serialize(input);
  }
  var isSomeObservable = (value) => {
    if (!value) {
      return false;
    }
    if (typeof Symbol.observable === "symbol" && typeof value[Symbol.observable] === "function") {
      return value === value[Symbol.observable]();
    }
    if (typeof value["@@observable"] === "function") {
      return value === value["@@observable"]();
    }
    return false;
  };
  var $transferable = /* @__PURE__ */ Symbol("thread.transferable");
  function isTransferDescriptor(thing) {
    return thing && typeof thing === "object" && thing[$transferable];
  }
  var isErrorEvent = (value) => value !== void 0 && value.error !== void 0;
  function createExpose(implementation, self2) {
    let exposeCalled = false;
    const activeSubscriptions = /* @__PURE__ */ new Map();
    const isMasterJobCancelMessage = (thing) => thing?.type === "cancel";
    const isMasterJobRunMessage = (thing) => thing?.type === "run";
    const isObservable = (thing) => isSomeObservable(thing) || isZenObservable(thing);
    function isZenObservable(thing) {
      return thing && typeof thing === "object" && typeof thing.subscribe === "function";
    }
    function deconstructTransfer(thing) {
      return isTransferDescriptor(thing) ? { payload: thing.send, transferables: thing.transferables } : { payload: thing, transferables: void 0 };
    }
    function postFunctionInitMessage() {
      const initMessage = {
        exposed: { type: "function" },
        type: "init"
        /* init */
      };
      implementation.postMessageToMaster(initMessage);
    }
    function postModuleInitMessage(methodNames) {
      const initMessage = {
        exposed: {
          methods: methodNames,
          type: "module"
        },
        type: "init"
        /* init */
      };
      implementation.postMessageToMaster(initMessage);
    }
    function postJobErrorMessage(uid, rawError) {
      const { payload: error, transferables } = deconstructTransfer(rawError);
      const errorMessage = {
        error: serialize(error),
        type: "error",
        uid
      };
      implementation.postMessageToMaster(errorMessage, transferables);
    }
    function postJobResultMessage(uid, completed, resultValue) {
      const { payload, transferables } = deconstructTransfer(resultValue);
      const resultMessage = {
        complete: completed ? true : void 0,
        payload,
        type: "result",
        uid
      };
      implementation.postMessageToMaster(resultMessage, transferables);
    }
    function postJobStartMessage(uid, resultType) {
      const startMessage = {
        resultType,
        type: "running",
        uid
      };
      implementation.postMessageToMaster(startMessage);
    }
    function postUncaughtErrorMessage(error) {
      try {
        const errorMessage = {
          error: serialize(error),
          type: "uncaughtError"
          /* uncaughtError */
        };
        implementation.postMessageToMaster(errorMessage);
      } catch (subError) {
        console.error(
          "Not reporting uncaught error back to master thread as it occured while reporting an uncaught error already.\nLatest error:",
          subError,
          "\nOriginal error:",
          error
        );
      }
    }
    async function runFunction(jobUID, fn, args) {
      let syncResult;
      try {
        syncResult = fn(...args);
      } catch (ex) {
        const error = ex;
        return postJobErrorMessage(jobUID, error);
      }
      const resultType = isObservable(syncResult) ? "observable" : "promise";
      postJobStartMessage(jobUID, resultType);
      if (isObservable(syncResult)) {
        const subscription = syncResult.subscribe(
          (value) => postJobResultMessage(jobUID, false, serialize(value)),
          (error) => {
            postJobErrorMessage(jobUID, serialize(error));
            activeSubscriptions.delete(jobUID);
          },
          () => {
            postJobResultMessage(jobUID, true);
            activeSubscriptions.delete(jobUID);
          }
        );
        activeSubscriptions.set(jobUID, subscription);
      } else {
        try {
          const result = await syncResult;
          postJobResultMessage(jobUID, true, serialize(result));
        } catch (error) {
          postJobErrorMessage(jobUID, serialize(error));
        }
      }
    }
    const expose2 = (exposed) => {
      if (!implementation.isWorkerRuntime()) {
        throw new Error("expose() called in the master thread.");
      }
      if (exposeCalled) {
        throw new Error("expose() called more than once. This is not possible. Pass an object to expose() if you want to expose multiple functions.");
      }
      exposeCalled = true;
      if (typeof exposed === "function") {
        implementation.subscribeToMasterMessages((messageData) => {
          if (isMasterJobRunMessage(messageData) && messageData.method === void 0) {
            runFunction(messageData.uid, exposed, messageData.args.map(deserialize));
          }
        });
        postFunctionInitMessage();
      } else if (typeof exposed === "object" && exposed !== null) {
        implementation.subscribeToMasterMessages((messageData) => {
          if (isMasterJobRunMessage(messageData) && messageData.method !== void 0) {
            runFunction(messageData.uid, exposed[messageData.method], messageData.args.map(deserialize));
          }
        });
        const methodNames = Object.keys(exposed).filter((key) => typeof exposed[key] === "function");
        postModuleInitMessage(methodNames);
      } else {
        throw new Error(`Invalid argument passed to expose(). Expected a function or an object, got: ${exposed}`);
      }
      implementation.subscribeToMasterMessages((messageData) => {
        if (isMasterJobCancelMessage(messageData)) {
          const jobUID = messageData.uid;
          const subscription = activeSubscriptions.get(jobUID);
          if (subscription) {
            subscription.unsubscribe();
            activeSubscriptions.delete(jobUID);
          }
        }
      });
    };
    if (typeof globalThis !== "undefined" && typeof self2.addEventListener === "function" && implementation.isWorkerRuntime()) {
      self2.addEventListener("error", (event) => {
        setTimeout(() => postUncaughtErrorMessage(isErrorEvent(event) ? event.error : event), 250);
      });
      self2.addEventListener("unhandledrejection", (event) => {
        const error = event.reason;
        if (error && typeof error.message === "string") {
          setTimeout(() => postUncaughtErrorMessage(error), 250);
        }
      });
    }
    if (typeof process !== "undefined" && typeof process.on === "function" && implementation.isWorkerRuntime()) {
      process.on("uncaughtException", (error) => {
        setTimeout(() => postUncaughtErrorMessage(error), 250);
      });
      process.on("unhandledRejection", (error) => {
        if (error && typeof error.message === "string") {
          setTimeout(() => postUncaughtErrorMessage(error), 250);
        }
      });
    }
    return expose2;
  }
  var isWorkerRuntime = function isWorkerRuntime2() {
    const isWindowContext = self !== void 0 && typeof Window !== "undefined" && self instanceof Window;
    return self?.postMessage !== void 0 && !isWindowContext;
  };
  var postMessageToMaster = function postMessageToMaster2(data, transferList) {
    self.postMessage(data, transferList);
  };
  var subscribeToMasterMessages = function subscribeToMasterMessages2(onMessage) {
    const messageHandler = (messageEvent) => {
      onMessage(messageEvent.data);
    };
    const unsubscribe = () => {
      self.removeEventListener("message", messageHandler);
    };
    self.addEventListener("message", messageHandler);
    return unsubscribe;
  };
  var addEventListener = self.addEventListener.bind(void 0);
  var postMessage = self.postMessage.bind(void 0);
  var removeEventListener = self.removeEventListener.bind(void 0);
  var expose = createExpose({
    isWorkerRuntime,
    postMessageToMaster,
    subscribeToMasterMessages
  }, {
    addEventListener,
    postMessage,
    removeEventListener
  });

  // src/worker/subtleHash.ts
  expose({
    async hash(data) {
      return await subtle.digest("SHA-256", data);
    }
  });
})();
