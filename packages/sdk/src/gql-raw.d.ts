/** The widget's Houdini shim imports OsaSwap's .gql documents as text. */
declare module '*.gql?raw' {
	const text: string;
	export default text;
}
