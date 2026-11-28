import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import {
	describeApiError,
	ERROR_CODE_CONTEXT_KEY,
	formatApiError,
	STATUS_CODE_CONTEXT_KEY,
} from './errors';
import { rpcUrl, validateBaseUrl } from './requests';

export const CREDENTIALS_NAME = 'transcodelyApi';

/**
 * Calendar API version this node is written against. Transcodely resolves an
 * unpinned request to whatever is current, so pinning keeps a future breaking
 * date from changing the shape of a running workflow.
 */
export const API_VERSION = '2026-05-03';

export type TranscodelyContext =
	| IExecuteFunctions
	| IHookFunctions
	| ILoadOptionsFunctions
	| IWebhookFunctions;

interface TranscodelyCredentials {
	apiKey: string;
	baseUrl?: string;
	appId?: string;
}

/**
 * Reads the node's credential, with the base URL validated before anything is
 * sent to it. An unusable base URL is a configuration error, not an API error.
 */
export async function getTranscodelyCredentials(
	context: TranscodelyContext,
): Promise<{ baseUrl: string; appId: string }> {
	const credentials = (await context.getCredentials(
		CREDENTIALS_NAME,
	)) as unknown as TranscodelyCredentials;

	const checked = validateBaseUrl(credentials?.baseUrl);
	if (!checked.ok) {
		throw new NodeOperationError(
			context.getNode(),
			'The Base URL on the Transcodely credential cannot be used',
			{
				description: `It was rejected because ${checked.reason}. Leave the field empty to use https://api.transcodely.com.`,
			},
		);
	}

	return {
		baseUrl: checked.baseUrl,
		appId: (credentials?.appId ?? '').trim(),
	};
}

/**
 * Calls one Connect-RPC procedure and returns its decoded response.
 *
 * Authentication is delegated to the credential so the API key never passes
 * through node code. A non-2xx answer is translated into a NodeApiError
 * carrying the API's own error code and customer-facing message; the raw
 * response body is never surfaced.
 */
export async function transcodelyApiRequest(
	context: TranscodelyContext,
	service: string,
	method: string,
	body: IDataObject,
	options: { itemIndex?: number; baseUrl?: string } = {},
): Promise<IDataObject> {
	const baseUrl = options.baseUrl ?? (await getTranscodelyCredentials(context)).baseUrl;

	const response = (await context.helpers.httpRequestWithAuthentication.call(
		context,
		CREDENTIALS_NAME,
		{
			method: 'POST',
			url: rpcUrl(baseUrl, service, method),
			headers: {
				'Content-Type': 'application/json',
				'Transcodely-Version': API_VERSION,
			},
			body,
			json: true,
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
		},
	)) as { statusCode: number; headers: Record<string, unknown>; body: unknown };

	if (response.statusCode >= 400) {
		const info = describeApiError(response.statusCode, response.headers, response.body);
		const apiError = new NodeApiError(
			context.getNode(),
			{ code: info.code, message: info.message } as JsonObject,
			{
				message: formatApiError(info),
				description: `${service}.${method} was refused by the Transcodely API.`,
				httpCode: String(info.statusCode),
				itemIndex: options.itemIndex,
			},
		);
		apiError.context[ERROR_CODE_CONTEXT_KEY] = info.code;
		apiError.context[STATUS_CODE_CONTEXT_KEY] = info.statusCode;
		throw apiError;
	}

	return (response.body ?? {}) as IDataObject;
}

/**
 * The app an operation should name, or '' to let the API decide.
 *
 * Every procedure this package calls accepts an app-scoped API key on its own:
 * when `app_id` is omitted the API acts on the key's app. The credential's
 * App ID is therefore only ever forwarded, never required — naming a different
 * app than the key's is refused by the API with `permission_denied`.
 */
export async function resolveAppId(context: TranscodelyContext): Promise<string> {
	const { appId } = await getTranscodelyCredentials(context);
	return appId;
}
