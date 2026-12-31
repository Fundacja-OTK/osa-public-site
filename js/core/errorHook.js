

let reporter = null;
export function setReporter(r) { reporter = r; }
export function reportApiFailure(f) {
  if (reporter) reporter.report({ message: 'api ' + f.action + ' [' + f.backend + ']: ' + f.message, kind: 'api' });
}
//osa:h2753f8d2ae14
