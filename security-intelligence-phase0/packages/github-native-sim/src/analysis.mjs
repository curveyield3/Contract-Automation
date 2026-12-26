import { V7ExecutionError, runProcess } from './execution.mjs';
import { V7_POLICY } from './v7-policy.mjs';

const EXACT_SLITHER_VERSION = V7_POLICY.tools.slither;
const COMMIT = /^[0-9a-f]{40}$/;

function redact(value, secrets = []) {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) text = text.replaceAll(secret, '<redacted-mutable-anvil-rpc>');
  }
  return text;
}

function raw(result = {}, secrets = []) {
  return {
    exitCode: Number.isInteger(result.exitCode) ? result.exitCode : -1,
    stdout: redact(result.stdout, secrets),
    stderr: redact(result.stderr, secrets),
    ...(result.signal ? { signal: result.signal } : {})
  };
}

function validateCommon(input, expectedVersion) {
  if (!input || typeof input !== 'object') throw new V7ExecutionError('ANALYSIS_CONFIGURATION_FAILURE', 'analysis input is required');
  if (input.version !== expectedVersion) {
    throw new V7ExecutionError('TOOLCHAIN_INTEGRITY_FAILURE', `requested tool version must equal ${expectedVersion}`, {
      expectedVersion,
      requestedVersion: input.version ?? null
    });
  }
  if (!COMMIT.test(input.sourceCommit ?? '')) throw new V7ExecutionError('SOURCE_INTEGRITY_FAILURE', 'sourceCommit must be a 40-hex commit');
  if (typeof input.projectRoot !== 'string' || input.projectRoot.length === 0) throw new V7ExecutionError('ANALYSIS_CONFIGURATION_FAILURE', 'projectRoot is required');
  if (typeof input.rawArtifactRef !== 'string' || !input.rawArtifactRef.startsWith('github-actions://')) {
    throw new V7ExecutionError('ANALYSIS_CONFIGURATION_FAILURE', 'rawArtifactRef must be a github-actions:// reference');
  }
}

function versionMatches(output, expected) {
  const text = `${output?.stdout ?? ''}\n${output?.stderr ?? ''}`;
  const escaped = expected.replaceAll('.', '\\.');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(text.trim());
}

function slitherResult(input, fields) {
  return { backend: 'slither', version: EXACT_SLITHER_VERSION, sourceCommit: input.sourceCommit, rawArtifactRef: input.rawArtifactRef, ...fields };
}
function parseSlitherOutput(output) {
  try {
    const parsed = JSON.parse(String(output ?? ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const detectors = Array.isArray(parsed?.results?.detectors) ? structuredClone(parsed.results.detectors) : [];
    return { success: parsed.success === true, detectors, findingCount: detectors.length };
  } catch { return null; }
}

export async function runSlitherAnalysis(input, { runCommand = runProcess } = {}) {
  validateCommon(input, EXACT_SLITHER_VERSION);
  const versionResult = await runCommand({ command: 'slither', args: ['--version'], cwd: input.projectRoot });
  if (!versionResult || versionResult.exitCode !== 0) return slitherResult(input, { status:'failed', terminal:true, failureKind:'TOOL_FAILURE', componentStatus:'FAILED', continuationDisposition:'CONTINUE_WITH_LIMITATION', rawOutput:raw(versionResult) });
  if (!versionMatches(versionResult, EXACT_SLITHER_VERSION)) throw new V7ExecutionError('TOOLCHAIN_INTEGRITY_FAILURE', 'Slither version does not match the V7 policy pin', { expectedVersion:EXACT_SLITHER_VERSION, stdout:String(versionResult.stdout ?? ''), stderr:String(versionResult.stderr ?? '') });
  const slitherArgs = input.standardJsonPath
    ? [input.standardJsonPath, '--solc-standard-json', '--json', '-']
    : ['.', '--json', '-'];
  const analysisResult = await runCommand({ command: 'slither', args: slitherArgs, cwd: input.projectRoot });
  if (!analysisResult || analysisResult.exitCode < 0) return slitherResult(input, { status:'failed', terminal:true, failureKind:'TOOL_FAILURE', componentStatus:'FAILED', continuationDisposition:'CONTINUE_WITH_LIMITATION', rawOutput:raw(analysisResult) });
  const parsed = parseSlitherOutput(analysisResult.stdout);
  if (parsed?.success === true) return slitherResult(input, { status:parsed.findingCount > 0 ? 'completed_with_findings' : 'completed', terminal:true, componentStatus:'COMPLETED', continuationDisposition:'COMPLETE_EVIDENCE', authoritativeFinding:false, findingCount:parsed.findingCount, detectors:parsed.detectors, rawOutput:raw(analysisResult) });
  if (analysisResult.exitCode !== 0 || parsed?.success === false) return slitherResult(input, { status:'completed_with_failures', terminal:true, failureKind:'ANALYSIS_COMPONENT_FAILURE', componentStatus:'COMPLETED_WITH_FAILURES', continuationDisposition:'CONTINUE_WITH_LIMITATION', rawOutput:raw(analysisResult) });
  return slitherResult(input, { status:'completed', terminal:true, componentStatus:'COMPLETED', continuationDisposition:'COMPLETE_EVIDENCE', rawOutput:raw(analysisResult) });
}

