import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useLanguage } from "@/i18n";

/** A question before something that can't be taken back, in the shop's own window and large enough for a finger. */
export type Question = { title: string; text?: string; yes: string; danger?: boolean; run: () => void };

export function Confirm({ question, onClose }: { question: Question | null; onClose: () => void }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  return (
    <AlertDialog open={!!question} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="w-[calc(100%-1.5rem)] max-w-sm rounded-3xl sm:rounded-3xl" data-testid="dialog-confirm">
        <AlertDialogHeader className="text-start">
          <AlertDialogTitle>{question?.title}</AlertDialogTitle>
          <AlertDialogDescription className={question?.text ? "leading-relaxed" : "sr-only"}>{question?.text || question?.title}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-row gap-2 sm:space-x-0">
          <AlertDialogCancel className="mt-0 h-12 flex-1 rounded-2xl text-[15px]" data-testid="button-confirm-no">{ar ? "رجوع" : "Back"}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => question?.run()}
            className={`h-12 flex-1 rounded-2xl text-[15px] font-bold ${question?.danger ? "border-red-600 bg-red-600 text-white" : ""}`}
            data-testid="button-confirm-yes"
          >
            {question?.yes}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
