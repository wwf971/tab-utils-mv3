// Signing in at the user pool of the deployment (Cognito), the way the doc pages of react-doc sign
// in (aws-utils, auth kind cognito): a user name and a password, then what Cognito asks next (the
// code of an authenticator app, a new password), with an app client the subsystem names in its
// status. The popup talks to the cognito-idp endpoint itself (no aws sdk). The refresh token is kept
// in extension storage, so a session outlives the popup and the browser; access tokens are renewed
// with it.
//
// Same answers as RemoteApi: { code, data?, message }, code 0 = done.

import { remoteCodeAuth, remoteCodeNetwork, type RemoteResult } from './RemoteApi'

export interface CognitoTokens {
  accessToken: string
  // empty on a refresh: Cognito keeps the refresh token it gave
  refreshToken: string
  expireAtMs: number
  // who signed in, from the access token
  userName: string
}

// what Cognito asks before it answers tokens
export interface CognitoChallenge {
  name: 'SOFTWARE_TOKEN_MFA' | 'NEW_PASSWORD_REQUIRED' | string
  session: string
  userName: string
}

export interface CognitoSignInAnswer {
  tokens?: CognitoTokens
  challenge?: CognitoChallenge
}

const cognitoTimeoutMs = 12000
export const CHALLENGE_MFA = 'SOFTWARE_TOKEN_MFA'
export const CHALLENGE_PASSWORD_NEW = 'NEW_PASSWORD_REQUIRED'

export async function cognitoSignIn(region: string, clientId: string, userName: string, password: string) {
  return authRead(await cognitoCall(region, 'InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH', ClientId: clientId, AuthParameters: { USERNAME: userName, PASSWORD: password }
  }), userName)
}

// the answer to what Cognito asked: { SOFTWARE_TOKEN_MFA_CODE } or { NEW_PASSWORD }
export async function cognitoChallengeAnswer(region: string, clientId: string, challenge: CognitoChallenge, responseMap: Record<string, string>) {
  return authRead(await cognitoCall(region, 'RespondToAuthChallenge', {
    ChallengeName: challenge.name, ClientId: clientId, Session: challenge.session,
    ChallengeResponses: { USERNAME: challenge.userName, ...responseMap }
  }), challenge.userName)
}

export async function cognitoRefresh(region: string, clientId: string, refreshToken: string, userName: string) {
  return authRead(await cognitoCall(region, 'InitiateAuth', {
    AuthFlow: 'REFRESH_TOKEN_AUTH', ClientId: clientId, AuthParameters: { REFRESH_TOKEN: refreshToken }
  }), userName)
}

// the refresh token ended at Cognito (signing out): every access token made from it stops working
export async function cognitoSignOut(region: string, clientId: string, refreshToken: string) {
  const result = await cognitoCall(region, 'RevokeToken', { Token: refreshToken, ClientId: clientId })
  return { code: result.code, message: result.message } as RemoteResult<unknown>
}

function claimsRead(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1] ?? ''
    const text = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='))
    return JSON.parse(decodeURIComponent(Array.from(text, (char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`).join('')))
  } catch {
    return {}
  }
}

function authRead(result: RemoteResult<Record<string, unknown>>, userName: string): RemoteResult<CognitoSignInAnswer> {
  if (result.code !== 0 || !result.data) return { code: result.code, message: result.message }
  const answer = result.data as {
    AuthenticationResult?: { AccessToken?: string, RefreshToken?: string, ExpiresIn?: number }
    ChallengeName?: string
    Session?: string
    ChallengeParameters?: Record<string, string>
  }
  const auth = answer.AuthenticationResult
  if (auth?.AccessToken) {
    const claims = claimsRead(auth.AccessToken)
    return {
      code: 0,
      data: {
        tokens: {
          accessToken: auth.AccessToken,
          refreshToken: auth.RefreshToken ?? '',
          expireAtMs: Date.now() + (auth.ExpiresIn ?? 3600) * 1000,
          userName: String(claims.username ?? userName ?? '')
        }
      }
    }
  }
  if (answer.ChallengeName) {
    const parameters = answer.ChallengeParameters ?? {}
    return {
      code: 0,
      data: { challenge: { name: answer.ChallengeName, session: answer.Session ?? '', userName: parameters.USER_ID_FOR_SRP || parameters.USERNAME || userName } }
    }
  }
  return { code: remoteCodeAuth, message: 'Cognito answered neither a session nor a question' }
}

async function cognitoCall(region: string, target: string, body: Record<string, unknown>): Promise<RemoteResult<Record<string, unknown>>> {
  if (!region) return { code: remoteCodeNetwork, message: 'The cloud did not say where its accounts sign in' }
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), cognitoTimeoutMs)
  try {
    const response = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-amz-json-1.1', 'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}` },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    const answer = await response.json().catch(() => ({})) as Record<string, unknown>
    if (!response.ok) {
      const type = String(answer.__type ?? '').split('#').pop() ?? ''
      const text = String(answer.message ?? answer.Message ?? type ?? 'Cognito refused')
      return { code: remoteCodeAuth, message: type === 'NotAuthorizedException' ? `Not signed in: ${text}` : text, data: { errorType: type } }
    }
    return { code: 0, data: answer }
  } catch (error) {
    const messageText = error instanceof Error && error.name === 'AbortError'
      ? 'Cognito did not answer in time'
      : `Cognito was not reached: ${error instanceof Error ? error.message : String(error)}`
    return { code: remoteCodeNetwork, message: messageText }
  } finally {
    clearTimeout(timeoutId)
  }
}
