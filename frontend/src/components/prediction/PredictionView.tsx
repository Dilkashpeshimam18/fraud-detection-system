import { FlaskConical } from "lucide-react";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui";

export function PredictionView() {
  return (
    <Card>
      <CardHeader title="Score transactions" description="Single and batch scoring against the champion model (threshold 0.345)." />
      <CardBody>
        <EmptyState
          icon={<FlaskConical size={20} />}
          title="Prediction Studio is in development"
          description="Interactive single and batch scoring will be available in an upcoming milestone. Scoring stores every transaction, prediction and fraud alert, so this workspace will ask for confirmation before submitting."
        />
      </CardBody>
    </Card>
  );
}
