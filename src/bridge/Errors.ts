import { tr } from '../l10n';

const bridgeErrors = {
    python64:'A 64-bit Python interpreter is required.',
    engineMissing:'Install matlabengine or set matlabLiveScript.pythonPath to an interpreter with the engine installed.',
    metadata:'Missing Engine metadata. Reinstall matlabengine from your MATLAB installation.',
    root:'The Engine uses MATLAB at {0}, which differs from the configured folder.',
    version:'The matlabengine and MATLAB versions do not match.',
    pythonVersion:'R2024b and R2025a require Python 3.9–3.12. Python 3.11 is recommended.',
    busy:'MATLAB is busy.',
    connected:'A session already exists.',
    wrongRoot:'MATLAB started from a different installation than the configured Engine.',
    offline:'MATLAB has not started.',
    unknown:'Unknown bridge method.',
    invalidPage:'Invalid page request.',
    missingVariable:'Variable unavailable.',
    unavailable:'Figure unavailable.',
    path:'Invalid snapshot path.',
    png:'Invalid PNG.',
} as const;

export function bridgeError(error:{key?:string;params?:string[];message:string}) {
    if (!error.key || !Object.hasOwn(bridgeErrors,error.key)) return error.message;
    return tr(bridgeErrors[error.key as keyof typeof bridgeErrors],...error.params??[]);
}
