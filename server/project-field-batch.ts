import { metadataBodyId, metadataInput } from './issue-metadata';
import { projectFieldBody, projectFieldInvalid, projectFieldRevision } from './project-custom-fields';

export function projectFieldBatchBody(raw: unknown) {
  const body = metadataInput(raw, ['revision', 'confirm', 'changes']);
  if (body.confirm !== true || !Array.isArray(body.changes) || !body.changes.length || body.changes.length > 20) throw projectFieldInvalid();
  const changes = body.changes.map(row => {
    const v = metadataInput(row, ['number', 'values']), number = metadataBodyId(v.number), patch = projectFieldBody({ revision: body.revision, values: v.values }, 'values');
    return { number, values: patch.values! };
  });
  if (new Set(changes.map(c => c.number)).size !== changes.length) throw projectFieldInvalid();
  return { revision: projectFieldRevision(body.revision), changes };
}
