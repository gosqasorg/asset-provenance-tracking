import { makeEncodedDeviceKey } from '~/utils/commonUtils/keyFuncs';

export async function createRecordDeviceInitializer (
  name: string,
  description: string,
  tags: string[] = [],
  children_key: string = '',
  hasParent: boolean = false,
  isPublicKey: boolean = false
): Promise<[string, FormData, object]> {
  const key = await makeEncodedDeviceKey();
  const record = {
    blobType: 'deviceInitializer',
    deviceName: name,  // Here because the object key doesn't match the variable name, we can't shorthand
    description,  // The object key and variable name are the same so you can shorthand
    tags,
    children_key,
    hasParent,
    isPublicKey
  };

  const formData = new FormData();
  formData.append('provenanceRecord', JSON.stringify(record));
  return [key, formData, record];
}