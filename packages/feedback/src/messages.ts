import type { ActionErrorCode, ActionVerb, FailClosedReasonCode, Locale } from "@talonlabs/protocol";

export interface MessageCatalog {
  successTitle: string;
  confirmTitle: string;
  errorTitle: string;
  success: (action: ActionVerb | undefined, target: string) => string;
  confirm: (first: string, second: string | null) => string;
  highRiskConfirm: (action: ActionVerb | undefined, target: string) => string;
  reject: (reason: FailClosedReasonCode) => { spoken: string; recovery: string };
  error: (code: ActionErrorCode) => { spoken: string; recovery: string };
  missing: { spoken: string; recovery: string };
}

const EN: MessageCatalog = {
  successTitle: "Done",
  confirmTitle: "Please confirm",
  errorTitle: "Could not complete",
  success: (action, target) => {
    const verb = action && action !== "unknown" ? action : "completed";
    if (verb === "completed") {
      return target ? `Done. Completed ${target}.` : "Done.";
    }
    return target ? `Done. ${capitalize(verb)} ${target}.` : `Done. ${capitalize(verb)} completed.`;
  },
  confirm: (first, second) => {
    if (second) {
      return `I found two possible matches: ${first} and ${second}. Say yes to confirm the first, or name the one you want.`;
    }
    return `I found ${first}. Say yes to confirm, or name a different target.`;
  },
  highRiskConfirm: (action, target) => {
    const verb = action && action !== "unknown" ? action : "continue with";
    return target
      ? `High-risk action: confirm ${verb} ${target}? Say yes to confirm, or cancel.`
      : `High-risk action: confirm ${verb}? Say yes to confirm, or cancel.`;
  },
  reject: (reason) => {
    switch (reason) {
      case "LOW_CONFIDENCE":
        return {
          spoken: "I am not confident enough to act on that command.",
          recovery: "Please repeat the command more specifically.",
        };
      case "AMBIGUOUS_DUPLICATE_NAME":
        return {
          spoken: "Several elements share the same name, so I cannot choose safely.",
          recovery: "Please say which one you want, for example left or right.",
        };
      case "NO_CANDIDATE":
        return {
          spoken: "I could not find a matching element on the page.",
          recovery: "Try naming the control as it appears on the page.",
        };
      case "STALE_SNAPSHOT":
        return {
          spoken: "The page changed before I could act.",
          recovery: "Please repeat the command so I can capture a fresh snapshot.",
        };
      case "UNSUPPORTED_ACTION":
        return {
          spoken: "That action is not supported on this page.",
          recovery: "Try a different command such as click, type, or scroll.",
        };
      case "SAFETY_POLICY_BLOCK":
        return {
          spoken: "I blocked that action because it is not allowed.",
          recovery: "Please choose a safer command.",
        };
      case "HIGH_RISK_CONFIRMATION_REQUIRED":
        return {
          spoken: "That action needs confirmation before I continue.",
          recovery: "Say yes to confirm, or cancel.",
        };
    }
  },
  error: (code) => {
    switch (code) {
      case "ELEMENT_NOT_FOUND":
        return {
          spoken: "I could not find that element.",
          recovery: "Try naming it as it appears on the page.",
        };
      case "ELEMENT_NOT_INTERACTABLE":
        return {
          spoken: "That element is not interactable right now.",
          recovery: "Scroll it into view or try a different control.",
        };
      case "TIMEOUT":
        return {
          spoken: "The action timed out.",
          recovery: "Please try again.",
        };
      case "ABORTED":
        return {
          spoken: "The action was cancelled because you started speaking.",
          recovery: "Tell me the new command.",
        };
      case "NAVIGATION_FAILED":
        return {
          spoken: "Navigation failed.",
          recovery: "Check the destination and try again.",
        };
      case "ADAPTER_ERROR":
        return {
          spoken: "The browser adapter reported an error.",
          recovery: "Please try the command again.",
        };
      case "VALIDATION_FAILED":
        return {
          spoken: "The command did not pass validation.",
          recovery: "Please rephrase the command and try again.",
        };
      case "REJECTED_BY_POLICY":
        return {
          spoken: "The action was rejected by policy.",
          recovery: "Please choose a different command.",
        };
      case "UNSUPPORTED_ACTION":
        return {
          spoken: "That action is not supported.",
          recovery: "Try click, type, select, scroll, or navigate.",
        };
      case "NONE":
        return {
          spoken: "The action finished without an error code.",
          recovery: "Please try again if the page did not change.",
        };
    }
  },
  missing: {
    spoken: "I could not produce feedback for this turn.",
    recovery: "Please try the command again.",
  },
};

const ZH: MessageCatalog = {
  successTitle: "\u5df2\u5b8c\u6210",
  confirmTitle: "\u8bf7\u786e\u8ba4",
  errorTitle: "\u65e0\u6cd5\u5b8c\u6210",
  success: (action, target) => {
    const verb = zhVerb(action);
    return target
      ? `\u5df2\u5b8c\u6210\u3002\u5df2${verb} ${target}\u3002`
      : `\u5df2\u5b8c\u6210\u3002`;
  },
  confirm: (first, second) => {
    if (second) {
      return `\u627e\u5230\u4e24\u4e2a\u53ef\u80fd\u7684\u76ee\u6807\uff1a${first} \u548c ${second}\u3002\u8bf7\u8bf4\u662f\u786e\u8ba4\u7b2c\u4e00\u4e2a\uff0c\u6216\u8bf4\u51fa\u4f60\u8981\u7684\u90a3\u4e00\u4e2a\u3002`;
    }
    return `\u627e\u5230 ${first}\u3002\u8bf7\u8bf4\u662f\u786e\u8ba4\uff0c\u6216\u8bf4\u51fa\u5176\u4ed6\u76ee\u6807\u3002`;
  },
  highRiskConfirm: (action, target) => {
    const verb = zhVerb(action);
    return target
      ? `\u9ad8\u98ce\u9669\u64cd\u4f5c\uff1a\u786e\u8ba4${verb} ${target} \u5417\uff1f\u8bf7\u8bf4\u786e\u8ba4\u7ee7\u7eed\uff0c\u6216\u8bf4\u53d6\u6d88\u3002`
      : `\u9ad8\u98ce\u9669\u64cd\u4f5c\uff1a\u786e\u8ba4${verb}\u5417\uff1f\u8bf7\u8bf4\u786e\u8ba4\u7ee7\u7eed\uff0c\u6216\u8bf4\u53d6\u6d88\u3002`;
  },
  reject: (reason) => {
    switch (reason) {
      case "LOW_CONFIDENCE":
        return {
          spoken: "\u6211\u8fd8\u4e0d\u591f\u786e\u5b9a\uff0c\u65e0\u6cd5\u6267\u884c\u8fd9\u6761\u547d\u4ee4\u3002",
          recovery: "\u8bf7\u518d\u8bf4\u5f97\u66f4\u5177\u4f53\u4e00\u4e9b\u3002",
        };
      case "AMBIGUOUS_DUPLICATE_NAME":
        return {
          spoken: "\u591a\u4e2a\u5143\u7d20\u540d\u79f0\u76f8\u540c\uff0c\u6211\u65e0\u6cd5\u5b89\u5168\u9009\u62e9\u3002",
          recovery: "\u8bf7\u8bf4\u660e\u4f60\u8981\u54ea\u4e00\u4e2a\uff0c\u4f8b\u5982\u5de6\u8fb9\u6216\u53f3\u8fb9\u3002",
        };
      case "NO_CANDIDATE":
        return {
          spoken: "\u9875\u9762\u4e0a\u627e\u4e0d\u5230\u5339\u914d\u7684\u5143\u7d20\u3002",
          recovery: "\u8bf7\u6309\u9875\u9762\u4e0a\u7684\u540d\u79f0\u518d\u8bd5\u4e00\u6b21\u3002",
        };
      case "STALE_SNAPSHOT":
        return {
          spoken: "\u9875\u9762\u5728\u6267\u884c\u524d\u5df2\u7ecf\u53d8\u5316\u3002",
          recovery: "\u8bf7\u518d\u8bd5\u4e00\u6b21\uff0c\u6211\u4f1a\u91cd\u65b0\u6355\u83b7\u9875\u9762\u3002",
        };
      case "UNSUPPORTED_ACTION":
        return {
          spoken: "\u8fd9\u4e2a\u9875\u9762\u4e0d\u652f\u6301\u8be5\u64cd\u4f5c\u3002",
          recovery: "\u8bf7\u6539\u7528\u70b9\u51fb\u3001\u8f93\u5165\u6216\u6eda\u52a8\u3002",
        };
      case "SAFETY_POLICY_BLOCK":
        return {
          spoken: "\u8be5\u64cd\u4f5c\u88ab\u5b89\u5168\u7b56\u7565\u62e6\u622a\u3002",
          recovery: "\u8bf7\u6539\u7528\u66f4\u5b89\u5168\u7684\u547d\u4ee4\u3002",
        };
      case "HIGH_RISK_CONFIRMATION_REQUIRED":
        return {
          spoken: "\u8fd9\u4e2a\u64cd\u4f5c\u9700\u8981\u5148\u786e\u8ba4\u3002",
          recovery: "\u8bf7\u8bf4\u662f\u786e\u8ba4\uff0c\u6216\u53d6\u6d88\u3002",
        };
    }
  },
  error: (code) => {
    switch (code) {
      case "ELEMENT_NOT_FOUND":
        return {
          spoken: "\u627e\u4e0d\u5230\u8fd9\u4e2a\u5143\u7d20\u3002",
          recovery: "\u8bf7\u6309\u9875\u9762\u4e0a\u7684\u540d\u79f0\u518d\u8bd5\u4e00\u6b21\u3002",
        };
      case "ELEMENT_NOT_INTERACTABLE":
        return {
          spoken: "\u8fd9\u4e2a\u5143\u7d20\u73b0\u5728\u65e0\u6cd5\u64cd\u4f5c\u3002",
          recovery: "\u8bf7\u6eda\u52a8\u5230\u53ef\u89c1\u4f4d\u7f6e\u540e\u518d\u8bd5\u4e00\u6b21\u3002",
        };
      case "TIMEOUT":
        return {
          spoken: "\u64cd\u4f5c\u8d85\u65f6\u4e86\u3002",
          recovery: "\u8bf7\u518d\u8bd5\u4e00\u6b21\u3002",
        };
      case "ABORTED":
        return {
          spoken: "\u64cd\u4f5c\u5df2\u53d6\u6d88\uff0c\u56e0\u4e3a\u4f60\u5f00\u59cb\u8bf4\u8bdd\u4e86\u3002",
          recovery: "\u8bf7\u8bf4\u51fa\u65b0\u7684\u547d\u4ee4\u3002",
        };
      case "NAVIGATION_FAILED":
        return {
          spoken: "\u5bfc\u822a\u5931\u8d25\u3002",
          recovery: "\u8bf7\u68c0\u67e5\u76ee\u6807\u540e\u518d\u8bd5\u4e00\u6b21\u3002",
        };
      case "ADAPTER_ERROR":
        return {
          spoken: "\u6d4f\u89c8\u5668\u9002\u914d\u5668\u62a5\u9519\u3002",
          recovery: "\u8bf7\u518d\u8bd5\u4e00\u6b21\u3002",
        };
      case "VALIDATION_FAILED":
        return {
          spoken: "\u547d\u4ee4\u672a\u901a\u8fc7\u6821\u9a8c\u3002",
          recovery: "\u8bf7\u6362\u4e00\u79cd\u8bf4\u6cd5\u540e\u518d\u8bd5\u4e00\u6b21\u3002",
        };
      case "REJECTED_BY_POLICY":
        return {
          spoken: "\u8be5\u64cd\u4f5c\u88ab\u7b56\u7565\u62d2\u7edd\u3002",
          recovery: "\u8bf7\u6539\u7528\u5176\u4ed6\u547d\u4ee4\u3002",
        };
      case "UNSUPPORTED_ACTION":
        return {
          spoken: "\u4e0d\u652f\u6301\u8be5\u64cd\u4f5c\u3002",
          recovery: "\u8bf7\u6539\u7528\u70b9\u51fb\u3001\u8f93\u5165\u3001\u9009\u62e9\u3001\u6eda\u52a8\u6216\u5bfc\u822a\u3002",
        };
      case "NONE":
        return {
          spoken: "\u64cd\u4f5c\u7ed3\u675f\uff0c\u4f46\u6ca1\u6709\u9519\u8bef\u7801\u3002",
          recovery: "\u5982\u679c\u9875\u9762\u6ca1\u6709\u53d8\u5316\uff0c\u8bf7\u518d\u8bd5\u4e00\u6b21\u3002",
        };
    }
  },
  missing: {
    spoken: "\u65e0\u6cd5\u4e3a\u8fd9\u4e00\u8f6e\u751f\u6210\u53cd\u9988\u3002",
    recovery: "\u8bf7\u518d\u8bd5\u4e00\u6b21\u3002",
  },
};

const MIXED: MessageCatalog = {
  ...ZH,
};

export function catalogFor(locale: Locale): MessageCatalog {
  if (locale === "zh") {
    return ZH;
  }
  if (locale === "mixed") {
    return MIXED;
  }
  return EN;
}

function capitalize(value: string): string {
  if (value.length === 0) {
    return value;
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function zhVerb(action: ActionVerb | undefined): string {
  switch (action) {
    case "click":
      return "\u70b9\u51fb";
    case "type":
      return "\u8f93\u5165";
    case "select":
      return "\u9009\u62e9";
    case "scroll":
      return "\u6eda\u52a8";
    case "navigate":
      return "\u6253\u5f00";
    case "screenshot":
      return "\u622a\u56fe";
    case "hover":
      return "\u60ac\u505c";
    case "wait":
      return "\u7b49\u5f85";
    case "cancel":
      return "\u53d6\u6d88";
    default:
      return "\u5b8c\u6210";
  }
}
