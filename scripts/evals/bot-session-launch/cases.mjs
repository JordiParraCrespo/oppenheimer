/** A case's message with the project put in. */
export const messageOf = ({ message }, project) => message.replaceAll('{{project}}', project);
