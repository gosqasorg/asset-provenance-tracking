import { createRecordDeviceInitializer } from "~/components/Forms/createDeviceUtils";
import { describe, expect, it} from 'vitest';
import * as z from "zod";

describe("General Tests", () => {

    it("Test createRecordDeviceInitializer function", async () => {

        let [key, formData, record] = await createRecordDeviceInitializer("hello", "hello2")

        const recordSchema = z.object({
            blobType: z.literal("deviceInitializer"),
            description: z.string(),
            deviceName: z.string(),
            tags: z.array(z.string()).optional(),
            children_key: z.union([z.string(), z.array(z.string())]),
            children_name: z.array(z.string()).optional(),  // Only groups may have children name
            hasParent: z.boolean().optional(),
            isPublicKey: z.boolean().optional()
        });
        
        const resultRecord = recordSchema.safeParse(record)
        expect(resultRecord.success).toBe(true);
    })

})